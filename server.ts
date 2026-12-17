import express from 'express'
import type { NextFunction, Request, Response } from 'express'
import cors from 'cors'
import { randomUUID } from 'node:crypto'
import { createServer } from 'node:http'
import { existsSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { Server } from 'socket.io'
import { z } from 'zod'
import { createDatabase, initializeDatabase } from './db.js'
import type { PersistedScene, SceneElement } from './db.js'
import { eloUpdate } from './elo.js'
import { GAMES, findGame } from './games.js'
import { createArenaDirector } from './arena.ts'
import { AudioService } from './audio.ts'
import { TwitchStreamer } from './streamer.ts'
import { TwitchChatBot, buildRoundAnnouncement, normalizeTwitchToken } from './twitchChat.ts'
import { getEngine } from './src/engine/index.ts'
import type { GameAction, GameStateBase } from './src/engine/types.ts'
import type { ArenaSnapshot, ChatMessage } from './src/types.ts'

function loadEnvFile() {
  const envPath = path.join(process.cwd(), '.env')
  if (!existsSync(envPath)) return
  try {
    for (const line of readFileSync(envPath, 'utf8').split(/\r?\n/)) {
      const trimmed = line.trim()
      if (!trimmed || trimmed.startsWith('#')) continue
      const separator = trimmed.indexOf('=')
      if (separator <= 0) continue
      const key = trimmed.slice(0, separator).trim()
      let value = trimmed.slice(separator + 1).trim()
      if (
        (value.startsWith('"') && value.endsWith('"')) ||
        (value.startsWith("'") && value.endsWith("'"))
      ) {
        value = value.slice(1, -1)
      }
      if (process.env[key] === undefined) process.env[key] = value
    }
  } catch (error) {
    console.warn('[env] could not read .env:', error instanceof Error ? error.message : error)
  }
}

loadEnvFile()

const port = Number(process.env.PORT || 8787)
function normalizePublicBase(value: string) {
  const trimmed = value.trim().replace(/\/+$/, '')
  try {
    const parsed = new URL(trimmed)
    const pathname = parsed.pathname.replace(/\/(?:live|arena|lobby|play)$/i, '').replace(/\/+$/, '')
    return `${parsed.origin}${pathname === '/' ? '' : pathname}`
  } catch {
    return trimmed.replace(/\/(?:live|arena|lobby|play)$/i, '')
  }
}

function resolvePublicUrl() {
  const explicit = process.env.PUBLIC_URL?.trim()
  if (explicit) return normalizePublicBase(explicit)
  const renderUrl = process.env.RENDER_EXTERNAL_URL?.trim()
  if (renderUrl) return normalizePublicBase(renderUrl)
  if (process.env.LOBBY_URL) {
    try {
      return new URL(process.env.LOBBY_URL).origin
    } catch {
      // ignore invalid lobby URL
    }
  }
  return `http://127.0.0.1:${port}`
}
function resolveLobbyLink(publicUrl: string) {
  const explicit = process.env.LOBBY_URL?.trim()
  if (!explicit) {
    return process.env.NODE_ENV === 'production' ? `${publicUrl}/lobby` : ''
  }
  try {
    const parsed = new URL(explicit, `${publicUrl}/`)
    if (!parsed.pathname || parsed.pathname === '/') parsed.pathname = '/lobby'
    return parsed.toString().replace(/\/+$/, '')
  } catch {
    return explicit
  }
}
const publicUrl = resolvePublicUrl()
const lobbyLink = resolveLobbyLink(publicUrl)

function numberEnv(key: string, fallback: number) {
  const raw = process.env[key]
  if (raw === undefined || raw.trim() === '') return fallback
  const value = Number(raw)
  return Number.isFinite(value) ? value : fallback
}

const app = express()
const httpServer = createServer(app)
const io = new Server(httpServer, {
  cors: { origin: process.env.CORS_ORIGIN ?? true },
  pingInterval: 25_000,
  pingTimeout: 30_000,
  maxHttpBufferSize: 2_000_000,
})

const db = await createDatabase()
await initializeDatabase(db)

const ALLOWED_YOUTUBE_HOSTS = new Set([
  'youtube.com',
  'www.youtube.com',
  'youtu.be',
  'm.youtube.com',
  'music.youtube.com',
])

const MAX_BODY_SIZE = '256kb'
const RATE_LIMIT_WINDOW_MS = 60_000
const RATE_LIMIT_MAX = Number(process.env.RATE_LIMIT_MAX ?? 600)
const MAX_FINISHED_MATCHES = Math.max(10, Number(process.env.MAX_FINISHED_MATCHES ?? 250))
const MAX_MUSIC_QUEUE = Math.max(10, Number(process.env.MAX_MUSIC_QUEUE ?? 200))
const MAX_CHALLENGES = Math.max(20, Number(process.env.MAX_CHALLENGES ?? 300))

type MatchFormat = 'BO3' | 'BO5' | 'BO7' | 'FIRST_TO_20'
type PlayerStatus = 'ready' | 'playing' | 'inactive'
type MatchStatus = 'waiting' | 'playing' | 'finished'

type Player = {
  id: string
  name: string
  elo: number
  wins: number
  losses: number
  status: PlayerStatus
  lastSeen: number
}

type Match = {
  id: string
  gameId: string
  gameName: string
  playerIds: string[]
  format: MatchFormat
  status: MatchStatus
  winnerId?: string
  startedAt: number
  finishedAt?: number
  replay?: unknown
  gameState?: GameStateBase
}

type Song = {
  id: string
  title: string
  url: string
  requestedBy: string
  status: 'queued' | 'playing'
}

type Challenge = {
  id: string
  fromId: string
  toId: string
  gameId: string
  gameName: string
  format: MatchFormat
  status: 'pending' | 'accepted' | 'declined'
  createdAt: number
}

const state = {
  players: [] as Player[],
  matches: [] as Match[],
  musicQueue: [] as Song[],
  scenes: [] as PersistedScene[],
  challenges: [] as Challenge[],
  liveScene: null as PersistedScene | null,
  lobbyLink,
}

const recentChat: ChatMessage[] = []
const screenFrames = new Map<string, string>()

let chatBot: TwitchChatBot | undefined
let streamer: TwitchStreamer | undefined
let audioService: AudioService | undefined
let lastAnnouncedRound = 0

function emitChatMessage(message: ChatMessage) {
  recentChat.push(message)
  if (recentChat.length > 40) recentChat.splice(0, recentChat.length - 40)
  io.emit('chat:message', message)
}

async function finishSong(songId: string) {
  const index = state.musicQueue.findIndex((song) => song.id === songId)
  if (index < 0) return
  const current = state.musicQueue[index]
  if (current.status !== 'playing') return
  state.musicQueue.splice(index, 1)
  const next = state.musicQueue.find((song) => song.status === 'queued')
  if (next) next.status = 'playing'
  await runDb('DELETE FROM music_queue WHERE id=?', [songId])
  if (next) {
    await runDb('UPDATE music_queue SET status=? WHERE id=?', ['playing', next.id])
  }
  io.emit('music:queue', state.musicQueue)
}

function getArenaMusicInfo() {
  return {
    playing: state.musicQueue.find((song) => song.status === 'playing') ?? null,
    upcoming: state.musicQueue.filter((song) => song.status !== 'playing').slice(0, 5),
  }
}

function withArenaMusic(snapshot: ArenaSnapshot): ArenaSnapshot {
  return { ...snapshot, music: getArenaMusicInfo() }
}

function announceRound(snapshot: ArenaSnapshot, force = false) {
  if (!force && snapshot.round === lastAnnouncedRound) return
  lastAnnouncedRound = snapshot.round
  chatBot?.sendMessage(
    buildRoundAnnouncement({
      round: snapshot.round,
      gameName: snapshot.gameName,
      gameIndex: snapshot.gameIndex,
      gameCount: snapshot.gameCount,
      publicUrl,
    }),
    { dropIfOffline: true },
  )
}

const arenaStepMs = Number(process.env.ARENA_STEP_MS ?? 1100)
const arena = createArenaDirector({
  stepMs: Number.isFinite(arenaStepMs) ? arenaStepMs : 1100,
  enabled: process.env.ARENA_ENABLED !== 'false',
  onUpdate: (snapshot) => {
    io.emit('arena:update', withArenaMusic(snapshot))
    announceRound(snapshot)
  },
})

function getPublicState() {
  return {
    ...state,
    chat: recentChat,
    arena: withArenaMusic(arena.getSnapshot()),
  }
}

function pruneFinishedMatches() {
  const finished = state.matches.filter((match) => match.status === 'finished')
  if (finished.length <= MAX_FINISHED_MATCHES) return
  const removeIds = new Set(
    [...finished]
      .sort((a, b) => (a.finishedAt ?? a.startedAt) - (b.finishedAt ?? b.startedAt))
      .slice(0, finished.length - MAX_FINISHED_MATCHES)
      .map((match) => match.id),
  )
  state.matches = state.matches.filter((match) => !removeIds.has(match.id))
}

function pruneMusicQueue() {
  if (state.musicQueue.length <= MAX_MUSIC_QUEUE) return
  const active = state.musicQueue.find((song) => song.status === 'playing')
  const queued = state.musicQueue.filter((song) => song.status !== 'playing')
  const kept = new Set(queued.slice(-(MAX_MUSIC_QUEUE - (active ? 1 : 0))).map((song) => song.id))
  state.musicQueue = state.musicQueue.filter(
    (song) => song.status === 'playing' || kept.has(song.id),
  )
}

function pruneChallenges() {
  if (state.challenges.length <= MAX_CHALLENGES) return
  const pending = state.challenges.filter((challenge) => challenge.status === 'pending')
  const resolvedLimit = Math.max(0, MAX_CHALLENGES - pending.length)
  const resolved = state.challenges
    .filter((challenge) => challenge.status !== 'pending')
    .sort((a, b) => b.createdAt - a.createdAt)
    .slice(0, resolvedLimit)
  const keep = new Set([...pending, ...resolved].map((challenge) => challenge.id))
  state.challenges = state.challenges.filter((challenge) => keep.has(challenge.id))
}

type AddSongResult =
  | { ok: true; song: Song; started: boolean; error?: undefined }
  | { ok: false; error: string; song?: undefined; started?: undefined }

async function addSongRequest(input: {
  url: string
  title?: string
  requestedBy: string
  autoPlay?: boolean
}): Promise<AddSongResult> {
  let url: URL
  try {
    url = new URL(input.url)
  } catch {
    return { ok: false, error: 'youtube_url_required' }
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') {
    return { ok: false, error: 'youtube_url_required' }
  }
  if (!ALLOWED_YOUTUBE_HOSTS.has(url.hostname)) {
    return { ok: false, error: 'youtube_url_required' }
  }
  const hasPlaying = state.musicQueue.some((entry) => entry.status === 'playing')
  const started = Boolean(input.autoPlay && !hasPlaying)
  const song: Song = {
    id: randomUUID(),
    title: input.title?.trim() || 'YouTube Request',
    url: input.url,
    requestedBy: input.requestedBy.slice(0, 40),
    status: started ? 'playing' : 'queued',
  }
  state.musicQueue.push(song)
  pruneMusicQueue()
  await runDb(
    'INSERT INTO music_queue(id,title,url,requested_by,status,created_at) VALUES(?,?,?,?,?,?)',
    [song.id, song.title, song.url, song.requestedBy, song.status, new Date().toISOString()],
  )
  io.emit('music:queue', state.musicQueue)
  return { ok: true, song, started }
}

async function resolveTwitchLogin(token: string | undefined): Promise<string> {
  const cleanToken = normalizeTwitchToken(token)
  if (!cleanToken || !process.env.TWITCH_CLIENT_ID) return ''
  try {
    const response = await fetch('https://api.twitch.tv/helix/users', {
      headers: {
        Authorization: `Bearer ${cleanToken}`,
        'Client-Id': process.env.TWITCH_CLIENT_ID,
      },
      signal: AbortSignal.timeout(4000),
    })
    if (!response.ok) return ''
    const payload = (await response.json()) as { data?: Array<{ login?: string }> }
    return payload.data?.[0]?.login ?? ''
  } catch {
    return ''
  }
}

audioService = new AudioService({
  getCurrentSong: () => state.musicQueue.find((song) => song.status === 'playing') ?? null,
  onSongFinished: (songId) => {
    void finishSong(songId).catch((error) => {
      console.warn('[audio] Queue konnte nach Songende nicht aktualisiert werden:', error instanceof Error ? error.message : error)
    })
  },
})
await audioService.start()

const botToken =
  process.env.TWITCH_BOT_OAUTH_TOKEN ||
  process.env.TWITCH_BOT_TOKEN ||
  process.env.TWITCH_ACCESS_TOKEN
const resolvedBotLogin = await resolveTwitchLogin(botToken)
if (!process.env.TWITCH_BOT_USERNAME && resolvedBotLogin) {
  process.env.TWITCH_BOT_USERNAME = resolvedBotLogin
}
if (!process.env.TWITCH_CHANNEL && resolvedBotLogin) {
  process.env.TWITCH_CHANNEL = resolvedBotLogin
}

chatBot = new TwitchChatBot({
  channel: process.env.TWITCH_CHANNEL || resolvedBotLogin,
  username: process.env.TWITCH_BOT_USERNAME || process.env.TWITCH_CHANNEL || resolvedBotLogin,
  token: botToken,
  publicUrl,
  onMessage: ({ name, text }) => {
    emitChatMessage({
      id: randomUUID(),
      name,
      text,
      timestamp: Date.now(),
    })
  },
  onSongRequest: async ({ url, requestedBy }) => {
    const result = await addSongRequest({ url, requestedBy, autoPlay: true })
    if ('error' in result) {
      return {
        ok: false,
        message:
          result.error === 'youtube_url_required'
            ? 'Nur YouTube-Links sind erlaubt.'
            : 'Songwunsch konnte nicht verarbeitet werden.',
      }
    }
    return {
      ok: true,
      message: result.started
        ? `Läuft jetzt: ${result.song.title} (für ${requestedBy})`
        : `In der Queue: ${result.song.title} (für ${requestedBy})`,
    }
  },
  getQueueSummary: () => ({
    playing: state.musicQueue.find((song) => song.status === 'playing') ?? null,
    upcoming: state.musicQueue.filter((song) => song.status !== 'playing'),
  }),
  onReady: () => {
    announceRound(arena.getSnapshot(), true)
  },
  onStatusChange: (status) => io.emit('chat:status', status),
})

streamer = new TwitchStreamer({
  streamKey: process.env.TWITCH_STREAM_KEY,
  audioUrl: audioService.streamUrl ?? undefined,
  pageUrl: process.env.STREAM_PAGE_URL || `http://127.0.0.1:${port}/live?stream=1`,
  width: numberEnv('STREAM_WIDTH', 1280),
  height: numberEnv('STREAM_HEIGHT', 720),
  fps: numberEnv('STREAM_FPS', 30),
  bitrate: process.env.STREAM_BITRATE || '3500k',
  preset: process.env.STREAM_PRESET || 'veryfast',
  display: process.env.STREAM_DISPLAY || ':99',
  rtmpUrl: process.env.TWITCH_RTMP_URL || undefined,
  onStatusChange: (status) => io.emit('stream:status', status),
})

// Zod schemas for all inputs
const sceneElementSchema = z.object({
  id: z.string().min(1).max(100),
  type: z.enum(['camera', 'microphone', 'screen', 'chat', 'timer', 'music', 'label', 'video', 'image', 'browser']),
  x: z.number(),
  y: z.number(),
  w: z.number().positive(),
  h: z.number().positive(),
  rotation: z.number(),
  opacity: z.number().min(0).max(1).default(1),
  zIndex: z.number().default(0),
  locked: z.boolean().default(false),
  visible: z.boolean().default(true),
  settings: z.record(z.string(), z.any()).default({}),
})

const sceneSchema = z.object({
  id: z.string().min(1).max(100),
  name: z.string().min(1).max(100),
  elements: z.array(sceneElementSchema),
  order_index: z.number().optional(),
})

const joinSchema = z.object({
  id: z.string().min(1).max(80),
  name: z.string().trim().min(1).max(40),
})

const matchSchema = z.object({
  gameId: z.string().min(1),
  gameName: z.string().min(1).max(80),
  playerIds: z.array(z.string().min(1)).length(2),
  format: z.enum(['BO3', 'BO5', 'BO7', 'FIRST_TO_20']),
})

const resultSchema = z.object({
  winnerId: z.string(),
  replay: z.unknown().optional(),
})

const matchActionSchema = z.object({
  playerId: z.string().min(1).max(100),
  action: z.record(z.string(), z.unknown()),
})

const musicSchema = z.object({
  title: z.string().max(100).optional(),
  url: z.string().url(),
  requestedBy: z.string().max(40).default('chat'),
})

const challengeSchema = z.object({
  fromId: z.string().min(1),
  toId: z.string().min(1),
  gameId: z.string().min(1),
  format: z.enum(['BO3', 'BO5', 'BO7', 'FIRST_TO_20']),
})

const challengeResponseSchema = z.object({ accept: z.boolean() })

const heartbeatSchema = z.object({ id: z.string().min(1).max(80) })

const chatSchema = z.object({
  playerId: z.string().max(80).optional(),
  name: z.string().trim().max(40).optional(),
  text: z.string().trim().min(1).max(500),
})

const screenFrameSchema = z.object({
  elementId: z.string().min(1).max(100),
  dataUrl: z.string().startsWith('data:image/jpeg').max(1_500_000),
})

async function runDb(sql: string, args: Array<string | number | null> = []) {
  if (!db) return
  try {
    await db.execute({ sql, args })
  } catch (error) {
    console.error('[db] query failed:', error instanceof Error ? error.message : error)
  }
}

function parseJson<T>(value: unknown, fallback: T): T {
  if (typeof value !== 'string') return fallback
  try {
    return JSON.parse(value) as T
  } catch {
    return fallback
  }
}

function asString(value: unknown, fallback = ''): string {
  return typeof value === 'string' ? value : fallback
}

function asNumber(value: unknown, fallback = 0): number {
  const parsed = typeof value === 'number' ? value : Number(value)
  return Number.isFinite(parsed) ? parsed : fallback
}

function createMatchState(gameId: string, playerIds: string[]): GameStateBase | undefined {
  const engine = getEngine(gameId)
  if (!engine) return undefined
  const seed = Math.floor(Math.random() * 900_000) + 1
  return engine.createInitialState(playerIds, { seed, difficulty: 'normal' })
}

function buildReplay(gameState: GameStateBase | undefined, actions: unknown[]) {
  return {
    gameState: gameState ?? null,
    actions,
    savedAt: Date.now(),
  }
}

function existingReplayActions(replay: unknown): unknown[] {
  if (replay && typeof replay === 'object' && 'actions' in replay) {
    const actions = (replay as { actions?: unknown }).actions
    if (Array.isArray(actions)) return actions
  }
  return []
}

async function finalizeMatch(match: Match, winnerId: string | undefined, replay?: unknown) {
  if (match.status === 'finished') return
  match.status = 'finished'
  if (winnerId && match.playerIds.includes(winnerId)) match.winnerId = winnerId
  else delete match.winnerId
  match.finishedAt = Date.now()
  if (replay !== undefined) match.replay = replay

  if (winnerId && match.playerIds.includes(winnerId)) {
    const [a, b] = match.playerIds
      .map((id) => state.players.find((entry) => entry.id === id))
      .filter(Boolean) as Player[]
    if (a && b) {
      const previousA = a.elo
      const previousB = b.elo
      const result = eloUpdate(a.elo, b.elo, a.id === winnerId)
      a.elo = result.a
      b.elo = result.b
      a.wins += a.id === winnerId ? 1 : 0
      a.losses += a.id === winnerId ? 0 : 1
      b.wins += b.id === winnerId ? 1 : 0
      b.losses += b.id === winnerId ? 0 : 1
      const nowIso = new Date().toISOString()
      await Promise.all([
        runDb('UPDATE players SET elo=?,wins=?,losses=?,updated_at=? WHERE id=?', [a.elo, a.wins, a.losses, nowIso, a.id]),
        runDb('UPDATE players SET elo=?,wins=?,losses=?,updated_at=? WHERE id=?', [b.elo, b.wins, b.losses, nowIso, b.id]),
        runDb('INSERT INTO elo_history(player_id,elo_change,new_elo,match_id,created_at) VALUES(?,?,?,?,?)', [a.id, a.elo - previousA, a.elo, match.id, nowIso]),
        runDb('INSERT INTO elo_history(player_id,elo_change,new_elo,match_id,created_at) VALUES(?,?,?,?,?)', [b.id, b.elo - previousB, b.elo, match.id, nowIso]),
      ])
    }
  }

  await runDb('UPDATE matches SET winner_id=?,status=?,replay_json=?,finished_at=? WHERE id=?', [
    match.winnerId ?? null,
    'finished',
    JSON.stringify(match.replay ?? null),
    new Date(match.finishedAt).toISOString(),
    match.id,
  ])
  io.emit('match:finished', match)
  io.emit('match:update', match)
  io.emit('players:update', state.players)
  pruneFinishedMatches()
}

async function loadStateFromDatabase() {
  if (!db) return
  try {
    const [playersResult, matchesResult, musicResult, scenesResult] = await Promise.all([
      db.execute('SELECT * FROM players'),
      db.execute('SELECT * FROM matches ORDER BY started_at ASC'),
      db.execute('SELECT * FROM music_queue ORDER BY created_at ASC'),
      db.execute('SELECT * FROM scenes ORDER BY order_index ASC'),
    ])

    state.players = playersResult.rows.map((row) => ({
      id: asString(row.id),
      name: asString(row.name, 'Player'),
      elo: asNumber(row.elo, 1200),
      wins: asNumber(row.wins, 0),
      losses: asNumber(row.losses, 0),
      status: 'ready' as const,
      lastSeen: Date.now(),
    }))

    state.matches = matchesResult.rows.map((row) => {
      const statusValue = asString(row.status, 'waiting')
      const status: MatchStatus =
        statusValue === 'finished' || statusValue === 'playing' ? statusValue : 'waiting'
      const startedAtIso = asString(row.started_at)
      const finishedAtIso = asString(row.finished_at)
      const match: Match = {
        id: asString(row.id),
        gameId: asString(row.game_id),
        gameName: findGame(asString(row.game_id))?.name ?? asString(row.game_id),
        playerIds: parseJson<string[]>(row.player_ids, []),
        format: asString(row.format, 'BO3') as MatchFormat,
        status,
        startedAt: Date.parse(startedAtIso) || Date.now(),
      }
      if (row.winner_id) match.winnerId = asString(row.winner_id)
      if (finishedAtIso && Number.isFinite(Date.parse(finishedAtIso))) {
        match.finishedAt = Date.parse(finishedAtIso)
      }
      if (row.replay_json) {
        match.replay = parseJson<unknown>(row.replay_json, null)
        if (
          match.status === 'playing' &&
          match.replay &&
          typeof match.replay === 'object' &&
          'gameState' in match.replay
        ) {
          match.gameState = (match.replay as { gameState?: GameStateBase }).gameState
        }
      }
      return match
    })

    state.musicQueue = musicResult.rows.map((row) => ({
      id: asString(row.id),
      title: asString(row.title, 'YouTube Request'),
      url: asString(row.url),
      requestedBy: asString(row.requested_by, 'chat'),
      status: asString(row.status) === 'playing' ? ('playing' as const) : ('queued' as const),
    }))

    state.scenes = scenesResult.rows.map((row) => ({
      id: asString(row.id),
      name: asString(row.name, 'Scene'),
      elements: parseJson<SceneElement[]>(row.elements_json, []),
      order_index: asNumber(row.order_index, 0),
    }))
  } catch (error) {
    console.warn('[db] could not restore state:', error instanceof Error ? error.message : error)
  }
}

await loadStateFromDatabase()

// Basic security headers, CORS, body parsing, and rate limiting.
app.disable('x-powered-by')
app.use((_req: Request, res: Response, next: NextFunction) => {
  res.setHeader('X-Content-Type-Options', 'nosniff')
  res.setHeader('X-Frame-Options', 'SAMEORIGIN')
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin')
  next()
})
app.use(cors({ origin: process.env.CORS_ORIGIN ?? true }))
app.use(express.json({ limit: MAX_BODY_SIZE }))

const rateBuckets = new Map<string, { count: number; resetAt: number }>()

app.use('/api', (req: Request, res: Response, next: NextFunction) => {
  if (req.path === '/health') return next()
  const key = req.ip ?? 'unknown'
  const now = Date.now()
  const bucket = rateBuckets.get(key)
  if (!bucket || bucket.resetAt <= now) {
    rateBuckets.set(key, { count: 1, resetAt: now + RATE_LIMIT_WINDOW_MS })
    return next()
  }
  bucket.count += 1
  if (bucket.count > RATE_LIMIT_MAX) {
    res.setHeader('Retry-After', Math.ceil((bucket.resetAt - now) / 1000))
    return res.status(429).json({ error: 'rate_limited' })
  }
  next()
})

const cleanupTimer = setInterval(() => {
  const now = Date.now()
  for (const [key, bucket] of rateBuckets) {
    if (bucket.resetAt <= now) rateBuckets.delete(key)
  }
}, RATE_LIMIT_WINDOW_MS)
cleanupTimer.unref()

// Health and catalog endpoints
app.get('/api/health', (_req, res) => {
  const arenaSnapshot = arena.getSnapshot()
  const streamStatus = streamer?.getStatus()
  const chatStatus = chatBot?.getStatus()
  res.json({
    ok: true,
    service: 'twitch-studio',
    database: db ? 'turso' : 'memory',
    uptime: Math.round(process.uptime()),
    timestamp: Date.now(),
    arena: {
      enabled: arenaSnapshot.enabled,
      running: arenaSnapshot.running,
      gameId: arenaSnapshot.gameId,
      round: arenaSnapshot.round,
      totalMatches: arenaSnapshot.totalMatches,
      errors: arenaSnapshot.errors,
    },
    stream: streamStatus
      ? { configured: streamStatus.configured, live: streamStatus.live, state: streamStatus.state }
      : null,
    chat: chatStatus
      ? { configured: chatStatus.configured, connected: chatStatus.joined, channel: chatStatus.channel }
      : null,
    audio: audioService?.getStatus() ?? null,
  })
})

app.get('/api/state', (_req, res) => res.json(getPublicState()))

app.get('/api/arena', (_req, res) => res.json(withArenaMusic(arena.getSnapshot())))

function isAdminRequest(req: Request) {
  const expected = process.env.ADMIN_TOKEN
  if (!expected) return true
  const headerToken = req.get('x-admin-token')
  const bearer = req.get('authorization')?.replace(/^Bearer\s+/i, '')
  return headerToken === expected || bearer === expected
}

app.get('/api/stream/status', (_req, res) => {
  if (!streamer) return res.status(503).json({ error: 'streaming_unavailable' })
  res.json(streamer.getStatus())
})

app.post('/api/stream/start', (req, res) => {
  if (!isAdminRequest(req)) return res.status(403).json({ error: 'forbidden' })
  if (!streamer) return res.status(503).json({ error: 'streaming_unavailable' })
  res.json(streamer.start())
})

app.post('/api/stream/stop', async (req, res) => {
  if (!isAdminRequest(req)) return res.status(403).json({ error: 'forbidden' })
  if (!streamer) return res.status(503).json({ error: 'streaming_unavailable' })
  res.json(await streamer.stop())
})

app.get('/api/audio/status', (_req, res) => {
  res.json(
    audioService?.getStatus() ?? {
      available: false,
      clients: 0,
      state: 'idle',
      ytDlpAvailable: false,
      ffmpegAvailable: false,
    },
  )
})

app.post('/api/audio/test', (_req, res) => {
  const result = audioService?.playTestTone(2) ?? {
    ok: false,
    message: 'Audio-Service ist nicht verfügbar.',
  }
  if (!result.ok) return res.status(409).json({ error: 'audio_test_unavailable', message: result.message })
  res.json(result)
})

app.get('/api/chat/status', (_req, res) => {
  if (!chatBot) return res.status(503).json({ error: 'chat_unavailable' })
  res.json(chatBot.getStatus())
})

app.get('/api/live/scene', (_req, res) => {
  res.json({ scene: state.liveScene })
})

app.post('/api/live/scene', (req, res) => {
  const parsed = z.object({ scene: sceneSchema.nullable() }).safeParse(req.body)
  if (!parsed.success) {
    return res.status(400).json({ error: 'invalid_scene', issues: parsed.error.issues })
  }
  state.liveScene = parsed.data.scene
    ? { ...parsed.data.scene, order_index: parsed.data.scene.order_index ?? 0 }
    : null
  if (state.liveScene) {
    const existingIndex = state.scenes.findIndex((scene) => scene.id === state.liveScene?.id)
    if (existingIndex >= 0) state.scenes[existingIndex] = state.liveScene
  }
  io.emit('scene:live', state.liveScene)
  res.json({ scene: state.liveScene })
})

app.get('/api/games', (_req, res) =>
  res.json({ count: GAMES.length, categories: ['board', 'action', 'memory', 'reflex', 'strategy'], games: GAMES }),
)

app.get('/api/games/:id', (req, res) => {
  const game = findGame(req.params.id)
  if (!game) return res.status(404).json({ error: 'game_not_found' })
  res.json(game)
})

// Players
app.post('/api/players', async (req, res) => {
  const parsed = joinSchema.safeParse(req.body)
  if (!parsed.success) return res.status(400).json({ error: 'invalid_player', issues: parsed.error.issues })
  const now = Date.now()
  let player = state.players.find((entry) => entry.id === parsed.data.id)
  if (player) {
    player.name = parsed.data.name
    player.status = 'ready'
    player.lastSeen = now
  } else {
    player = { id: parsed.data.id, name: parsed.data.name, elo: 1200, wins: 0, losses: 0, status: 'ready', lastSeen: now }
    state.players.push(player)
  }
  await runDb(
    'INSERT INTO players(id,name,elo,wins,losses,updated_at) VALUES(?,?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET name=excluded.name,elo=excluded.elo,wins=excluded.wins,losses=excluded.losses,updated_at=excluded.updated_at',
    [player.id, player.name, player.elo, player.wins, player.losses, new Date().toISOString()],
  )
  io.emit('players:update', state.players)
  res.json(player)
})

app.get('/api/players/:id', (req, res) => {
  const player = state.players.find((entry) => entry.id === req.params.id)
  if (!player) return res.status(404).json({ error: 'player_not_found' })
  const history = state.matches
    .filter((match) => match.status === 'finished' && match.playerIds.includes(player.id))
    .map((match) => ({
      matchId: match.id,
      gameName: match.gameName,
      won: match.winnerId === player.id,
      finishedAt: match.finishedAt ?? match.startedAt,
    }))
  res.json({ player, history })
})

// Matches
app.post('/api/matches', async (req, res) => {
  const parsed = matchSchema.safeParse(req.body)
  if (!parsed.success) return res.status(400).json({ error: 'invalid_match', issues: parsed.error.issues })
  const { playerIds } = parsed.data
  if (playerIds[0] === playerIds[1]) return res.status(400).json({ error: 'same_player_not_allowed' })
  const [first, second] = playerIds.map((id) => state.players.find((entry) => entry.id === id))
  if (!first || !second) return res.status(400).json({ error: 'player_not_found' })
  const game = findGame(parsed.data.gameId)
  const gameState = createMatchState(parsed.data.gameId, playerIds)
  const match: Match = {
    id: randomUUID(),
    gameId: parsed.data.gameId,
    gameName: game?.name ?? parsed.data.gameName,
    playerIds,
    format: parsed.data.format,
    status: gameState ? 'playing' : 'waiting',
    startedAt: Date.now(),
  }
  if (gameState) {
    match.gameState = gameState
    match.replay = buildReplay(gameState, [])
  }
  state.matches.push(match)
  await runDb(
    'INSERT INTO matches(id,game_id,player_ids,format,status,started_at,replay_json) VALUES(?,?,?,?,?,?,?)',
    [
      match.id,
      match.gameId,
      JSON.stringify(match.playerIds),
      match.format,
      match.status,
      new Date(match.startedAt).toISOString(),
      JSON.stringify(match.replay ?? null),
    ],
  )
  io.emit('match:update', match)
  res.status(201).json(match)
})

app.post('/api/matches/:id/result', async (req, res) => {
  const match = state.matches.find((entry) => entry.id === req.params.id)
  if (!match) return res.status(404).json({ error: 'match_not_found' })
  if (match.status === 'finished') return res.status(409).json({ error: 'match_already_finished' })
  const parsed = resultSchema.safeParse(req.body)
  if (!parsed.success) return res.status(400).json({ error: 'invalid_result' })
  if (!match.playerIds.includes(parsed.data.winnerId)) return res.status(400).json({ error: 'winner_not_in_match' })
  await finalizeMatch(match, parsed.data.winnerId, parsed.data.replay)
  res.json(match)
})

app.post('/api/matches/:id/action', async (req, res) => {
  const match = state.matches.find((entry) => entry.id === req.params.id)
  if (!match) return res.status(404).json({ error: 'match_not_found' })
  if (match.status === 'finished') return res.status(409).json({ error: 'match_already_finished' })
  const parsed = matchActionSchema.safeParse(req.body)
  if (!parsed.success) return res.status(400).json({ error: 'invalid_action' })
  const { playerId } = parsed.data
  const action = parsed.data.action as unknown as GameAction
  if (typeof action.type !== 'string') return res.status(400).json({ error: 'invalid_action' })
  if (!match.playerIds.includes(playerId)) return res.status(403).json({ error: 'player_not_in_match' })
  const engine = getEngine(match.gameId)
  if (!engine) return res.status(400).json({ error: 'game_engine_not_found' })
  if (!match.gameState) {
    match.gameState = engine.createInitialState(match.playerIds, { seed: Date.now() % 1_000_000, difficulty: 'normal' })
    match.status = 'playing'
    match.replay = buildReplay(match.gameState, existingReplayActions(match.replay))
  }
  const outcome = engine.applyAction(match.gameState, playerId, action)
  if (outcome.error) return res.status(400).json({ error: 'invalid_action', message: outcome.error })
  match.gameState = outcome.state
  const actions = [...existingReplayActions(match.replay), { playerId, action, at: Date.now() }]
  const replay = buildReplay(outcome.state, actions)
  match.replay = replay
  await runDb(
    'INSERT INTO match_turns(match_id,turn_number,player_id,move_json,timestamp) VALUES(?,?,?,?,?)',
    [match.id, outcome.state.turn, playerId, JSON.stringify(action), new Date().toISOString()],
  )
  const finished = outcome.state.status === 'finished'
  if (finished) {
    await finalizeMatch(match, outcome.state.winnerId, replay)
  } else {
    await runDb('UPDATE matches SET status=?,replay_json=? WHERE id=?', [
      'playing',
      JSON.stringify(replay),
      match.id,
    ])
    io.emit('match:update', match)
  }
  res.json(match)
})

// Challenges
app.post('/api/challenges', (req, res) => {
  const parsed = challengeSchema.safeParse(req.body)
  if (!parsed.success) return res.status(400).json({ error: 'invalid_challenge', issues: parsed.error.issues })
  if (parsed.data.fromId === parsed.data.toId) return res.status(400).json({ error: 'same_player_not_allowed' })
  const from = state.players.find((entry) => entry.id === parsed.data.fromId)
  const to = state.players.find((entry) => entry.id === parsed.data.toId)
  if (!from || !to) return res.status(400).json({ error: 'player_not_found' })
  const game = findGame(parsed.data.gameId)
  if (!game) return res.status(400).json({ error: 'game_not_found' })
  const challenge: Challenge = {
    id: randomUUID(),
    fromId: from.id,
    toId: to.id,
    gameId: game.id,
    gameName: game.name,
    format: parsed.data.format,
    status: 'pending',
    createdAt: Date.now(),
  }
  state.challenges.push(challenge)
  pruneChallenges()
  io.emit('challenges:update', state.challenges)
  res.status(201).json(challenge)
})

app.post('/api/challenges/:id/respond', async (req, res) => {
  const challenge = state.challenges.find((entry) => entry.id === req.params.id)
  if (!challenge) return res.status(404).json({ error: 'challenge_not_found' })
  if (challenge.status !== 'pending') return res.status(409).json({ error: 'challenge_already_resolved' })
  const parsed = challengeResponseSchema.safeParse(req.body)
  if (!parsed.success) return res.status(400).json({ error: 'invalid_response' })

  if (!parsed.data.accept) {
    challenge.status = 'declined'
    io.emit('challenges:update', state.challenges)
    return res.json({ challenge })
  }

  challenge.status = 'accepted'
  const matchPlayerIds = [challenge.fromId, challenge.toId]
  const gameState = createMatchState(challenge.gameId, matchPlayerIds)
  const match: Match = {
    id: randomUUID(),
    gameId: challenge.gameId,
    gameName: challenge.gameName,
    playerIds: matchPlayerIds,
    format: challenge.format,
    status: gameState ? 'playing' : 'waiting',
    startedAt: Date.now(),
  }
  if (gameState) {
    match.gameState = gameState
    match.replay = buildReplay(gameState, [])
  }
  state.matches.push(match)
  await runDb(
    'INSERT INTO matches(id,game_id,player_ids,format,status,started_at,replay_json) VALUES(?,?,?,?,?,?,?)',
    [
      match.id,
      match.gameId,
      JSON.stringify(match.playerIds),
      match.format,
      match.status,
      new Date(match.startedAt).toISOString(),
      JSON.stringify(match.replay ?? null),
    ],
  )
  io.emit('challenges:update', state.challenges)
  io.emit('match:update', match)
  res.status(201).json({ challenge, match })
})

// Music queue
app.post('/api/music', async (req, res) => {
  const parsed = musicSchema.safeParse(req.body)
  if (!parsed.success) return res.status(400).json({ error: 'invalid_song', issues: parsed.error.issues })
  const result = await addSongRequest({
    title: parsed.data.title,
    url: parsed.data.url,
    requestedBy: parsed.data.requestedBy,
    autoPlay: true,
  })
  if ('error' in result) return res.status(400).json({ error: result.error })
  res.status(201).json(result.song)
})

app.post('/api/music/:id/play', async (req, res) => {
  const song = state.musicQueue.find((entry) => entry.id === req.params.id)
  if (!song) return res.status(404).json({ error: 'song_not_found' })
  for (const entry of state.musicQueue) entry.status = 'queued'
  song.status = 'playing'
  await Promise.all(
    state.musicQueue.map((entry) =>
      runDb('UPDATE music_queue SET status=? WHERE id=?', [entry.status, entry.id]),
    ),
  )
  io.emit('music:queue', state.musicQueue)
  audioService?.retry()
  res.json(song)
})

app.delete('/api/music/:id', async (req, res) => {
  const removed = state.musicQueue.find((song) => song.id === req.params.id)
  state.musicQueue = state.musicQueue.filter((song) => song.id !== req.params.id)
  let promoted: Song | null = null
  if (removed?.status === 'playing') {
    promoted = state.musicQueue.find((song) => song.status === 'queued') ?? null
    if (promoted) promoted.status = 'playing'
  }
  await runDb('DELETE FROM music_queue WHERE id=?', [req.params.id])
  if (promoted) {
    await runDb('UPDATE music_queue SET status=? WHERE id=?', ['playing', promoted.id])
  }
  io.emit('music:queue', state.musicQueue)
  res.status(204).end()
})

// Scene management
app.get('/api/scenes', async (_req, res) => {
  if (db) {
    try {
      const result = await db.execute('SELECT * FROM scenes ORDER BY order_index ASC')
      if (result.rows.length > 0) {
        state.scenes = result.rows.map((row) => ({
          id: asString(row.id),
          name: asString(row.name, 'Scene'),
          elements: parseJson<SceneElement[]>(row.elements_json, []),
          order_index: asNumber(row.order_index, 0),
        }))
      }
    } catch (error) {
      console.warn('[db] could not load scenes:', error instanceof Error ? error.message : error)
    }
  }
  res.json(state.scenes)
})

app.post('/api/scenes', async (req, res) => {
  const parsed = sceneSchema.safeParse(req.body)
  if (!parsed.success) return res.status(400).json({ error: 'invalid_scene', issues: parsed.error.issues })
  const scene: PersistedScene = { ...parsed.data, order_index: parsed.data.order_index ?? state.scenes.length }
  const existingIndex = state.scenes.findIndex((entry) => entry.id === scene.id)
  if (existingIndex >= 0) state.scenes[existingIndex] = scene
  else state.scenes.push(scene)
  if (state.liveScene?.id === scene.id) {
    state.liveScene = scene
    io.emit('scene:live', state.liveScene)
  }
  await runDb(
    'INSERT INTO scenes(id, name, elements_json, order_index, updated_at) VALUES(?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET name=excluded.name, elements_json=excluded.elements_json, order_index=excluded.order_index, updated_at=excluded.updated_at',
    [scene.id, scene.name, JSON.stringify(scene.elements), scene.order_index, new Date().toISOString()],
  )
  io.emit('scenes:update', state.scenes)
  res.status(201).json(scene)
})

app.delete('/api/scenes/:id', async (req, res) => {
  state.scenes = state.scenes.filter((scene) => scene.id !== req.params.id)
  if (state.liveScene?.id === req.params.id) {
    state.liveScene = null
    io.emit('scene:live', null)
  }
  await runDb('DELETE FROM scenes WHERE id = ?', [req.params.id])
  io.emit('scenes:update', state.scenes)
  res.status(204).end()
})

// Twitch integration
app.get('/api/twitch/status', (_req, res) =>
  res.json({
    authenticated: Boolean(
      process.env.TWITCH_ACCESS_TOKEN ||
        process.env.TWITCH_BOT_OAUTH_TOKEN ||
        process.env.TWITCH_BOT_TOKEN,
    ),
    configured: Boolean(process.env.TWITCH_CLIENT_ID && process.env.TWITCH_CLIENT_SECRET),
    channel: process.env.TWITCH_CHANNEL ? '[configured]' : null,
    chat: chatBot?.getStatus(),
    stream: streamer?.getStatus(),
  }),
)

app.get('/api/twitch/login', (req, res) => {
  if (!process.env.TWITCH_CLIENT_ID || !req.query.redirect_uri) {
    return res.status(400).json({ error: 'twitch_oauth_not_configured' })
  }
  const redirectUri = String(req.query.redirect_uri)
  try {
    const parsed = new URL(redirectUri)
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') throw new Error('invalid protocol')
  } catch {
    return res.status(400).json({ error: 'invalid_redirect_uri' })
  }
  const scopes = 'channel:read:stream_status channel:manage:broadcast chat:read chat:edit'
  res.redirect(
    `https://id.twitch.tv/oauth2/authorize?client_id=${encodeURIComponent(process.env.TWITCH_CLIENT_ID)}&redirect_uri=${encodeURIComponent(redirectUri)}&response_type=code&scope=${encodeURIComponent(scopes)}`,
  )
})

app.post('/api/twitch/callback', async (req, res) => {
  const parsed = z.object({ code: z.string().min(1), redirectUri: z.string().url() }).safeParse(req.body)
  if (!parsed.success) return res.status(400).json({ error: 'invalid_callback' })
  if (!process.env.TWITCH_CLIENT_ID || !process.env.TWITCH_CLIENT_SECRET) {
    return res.status(503).json({ error: 'twitch_oauth_not_configured' })
  }
  try {
    const response = await fetch('https://id.twitch.tv/oauth2/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        client_id: process.env.TWITCH_CLIENT_ID,
        client_secret: process.env.TWITCH_CLIENT_SECRET,
        code: parsed.data.code,
        grant_type: 'authorization_code',
        redirect_uri: parsed.data.redirectUri,
      }),
    })
    if (!response.ok) return res.status(response.status).json({ error: 'twitch_token_exchange_failed' })
    const payload = (await response.json()) as {
      access_token: string
      scope?: string[] | string
    }
    const scopes = Array.isArray(payload.scope)
      ? payload.scope
      : String(payload.scope ?? '').split(/\s+/).filter(Boolean)
    if (
      scopes.length > 0 &&
      (!scopes.includes('chat:read') || !scopes.includes('chat:edit'))
    ) {
      return res.status(403).json({ error: 'twitch_scope_missing' })
    }
    process.env.TWITCH_ACCESS_TOKEN = payload.access_token
    let login = ''
    if (process.env.TWITCH_CLIENT_ID) {
      try {
        const userResponse = await fetch('https://api.twitch.tv/helix/users', {
          headers: {
            Authorization: `Bearer ${payload.access_token}`,
            'Client-Id': process.env.TWITCH_CLIENT_ID,
          },
        })
        if (userResponse.ok) {
          const userPayload = (await userResponse.json()) as {
            data?: Array<{ login?: string }>
          }
          login = userPayload.data?.[0]?.login ?? ''
        }
      } catch {
        // Login lookup is helpful but not required for OAuth completion.
      }
    }
    if (!process.env.TWITCH_CHANNEL && login) process.env.TWITCH_CHANNEL = login
    if (!process.env.TWITCH_BOT_USERNAME && login) process.env.TWITCH_BOT_USERNAME = login
    const channel = process.env.TWITCH_CHANNEL || login || undefined
    chatBot?.setCredentials({
      token: payload.access_token,
      username: process.env.TWITCH_BOT_USERNAME || channel,
      channel,
    })
    res.json({ authenticated: true, channel: channel ?? null })
  } catch {
    res.status(502).json({ error: 'twitch_unreachable' })
  }
})

// Real-time Socket.IO events
io.on('connection', (socket) => {
  socket.emit('studio:state', getPublicState())
  socket.emit('challenges:update', state.challenges)
  socket.emit('arena:update', withArenaMusic(arena.getSnapshot()))
  socket.emit('scene:live', state.liveScene)
  socket.emit('screen:frames', Object.fromEntries(screenFrames))

  socket.on('heartbeat', (payload: unknown) => {
    const parsed = heartbeatSchema.safeParse(payload)
    if (!parsed.success) return
    const player = state.players.find((entry) => entry.id === parsed.data.id)
    if (!player) return
    player.lastSeen = Date.now()
    if (player.status === 'inactive') {
      player.status = 'ready'
      io.emit('players:update', state.players)
    }
  })

  socket.on('chat:message', (payload: unknown) => {
    const parsed = chatSchema.safeParse(payload)
    if (!parsed.success) return
    emitChatMessage({
      id: randomUUID(),
      playerId: parsed.data.playerId,
      name: parsed.data.name?.trim() || 'Gast',
      text: parsed.data.text,
      timestamp: Date.now(),
    })
  })

  socket.on('studio:screen-frame', (payload: unknown) => {
    const parsed = screenFrameSchema.safeParse(payload)
    if (!parsed.success) return
    if (!screenFrames.has(parsed.data.elementId) && screenFrames.size >= 80) {
      const oldest = screenFrames.keys().next().value
      if (oldest) screenFrames.delete(oldest)
    }
    screenFrames.set(parsed.data.elementId, parsed.data.dataUrl)
    io.emit('screen:frame', parsed.data)
  })

  socket.on('disconnect', () => undefined)
})

const inactivityTimer = setInterval(() => {
  const cutoff = Date.now() - Number(process.env.PLAYER_INACTIVITY_MS ?? 300000)
  let changed = false
  for (const player of state.players) {
    if (player.status !== 'playing' && player.lastSeen < cutoff) {
      player.status = 'inactive'
      changed = true
    }
  }
  if (changed) io.emit('players:update', state.players)
}, 15000)

// API 404 handler and global error handler
app.use('/api', (_req, res) => res.status(404).json({ error: 'not_found' }))

app.use((error: unknown, _req: Request, res: Response, _next: NextFunction) => {
  const message = error instanceof Error ? error.message : 'unknown_error'
  if (message.includes('entity.parse.failed')) {
    return res.status(400).json({ error: 'invalid_json' })
  }
  console.error('[server] unhandled error:', error)
  res.status(500).json({ error: 'internal_error' })
})

if (process.env.NODE_ENV === 'production') {
  const buildPath = path.join(process.cwd(), 'dist')
  if (existsSync(buildPath)) {
    app.use(express.static(buildPath))
    app.use((req, res, next) => {
      if (req.method === 'GET' && req.accepts('html')) res.sendFile(path.join(buildPath, 'index.html'))
      else next()
    })
  }
}

httpServer.keepAliveTimeout = 65_000
httpServer.headersTimeout = 66_000
httpServer.on('clientError', (_error, socket) => {
  if (socket.writable) socket.end('HTTP/1.1 400 Bad Request\r\n\r\n')
})
arena.start()
chatBot?.start()
httpServer.listen(port, '0.0.0.0', () => {
  console.log(
    `Twitch Studio server listening on ${port} (${db ? 'turso' : 'memory'} storage, arena ${arena.isRunning() ? 'live' : 'disabled'})`,
  )
  if (streamer?.configured) {
    if (process.env.AUTO_STREAM === 'true') {
      const streamStatus = streamer.start()
      console.log(`[stream] Autostart: ${streamStatus.state}`)
    } else {
      console.log(
        '[stream] Stream-Key gesetzt, Autostart aus (manuell im Studio starten oder AUTO_STREAM=true setzen)',
      )
    }
  }
})

process.on('unhandledRejection', (reason) => {
  console.error('[server] unhandled rejection:', reason instanceof Error ? reason.message : reason)
})
process.on('uncaughtException', (error) => {
  console.error('[server] uncaught exception:', error)
})

let shuttingDown = false
function shutdown(signal: string) {
  if (shuttingDown) return
  shuttingDown = true
  console.log(`[server] ${signal} received, shutting down...`)
  arena.stop()
  chatBot?.stop()
  audioService?.close()
  clearInterval(inactivityTimer)
  clearInterval(cleanupTimer)
  io.close()
  const forceExit = setTimeout(() => process.exit(0), 8000)
  forceExit.unref()
  void (async () => {
    try {
      await streamer?.stop()
    } catch (error) {
      console.error('[stream] shutdown failed:', error instanceof Error ? error.message : error)
    }
    httpServer.close(() => process.exit(0))
  })()
}
process.on('SIGTERM', () => shutdown('SIGTERM'))
process.on('SIGINT', () => shutdown('SIGINT'))
