import express from 'express'
import cors from 'cors'
import { randomUUID } from 'node:crypto'
import { createServer } from 'node:http'
import { existsSync } from 'node:fs'
import path from 'node:path'
import { Server } from 'socket.io'
import { z } from 'zod'
import { createDatabase, initializeDatabase } from './db.js'

import { SceneElement } from './db.js'

const app = express()
// ... existing code ...
const db = createDatabase()
await initializeDatabase(db)

// Zod schemas for Studio
const sceneElementSchema = z.object({
  id: z.string(),
  type: z.enum(['camera', 'screen', 'chat', 'timer', 'music', 'label', 'video', 'image', 'browser']),
  x: z.number(),
  y: z.number(),
  w: z.number(),
  h: z.number(),
  rotation: z.number(),
  opacity: z.number().default(1),
  zIndex: z.number().default(0),
  locked: z.boolean().default(false),
  visible: z.boolean().default(true),
  settings: z.record(z.any()).default({})
})

const sceneSchema = z.object({
  id: z.string(),
  name: z.string().min(1).max(100),
  elements: z.array(sceneElementSchema),
  order_index: z.number().optional()
})

const state = {
  players: [] as Array<{ id: string; name: string; elo: number; wins: number; losses: number; status: 'ready' | 'playing' | 'inactive'; lastSeen: number }>,
  matches: [] as Array<{ id: string; gameId: string; gameName: string; playerIds: string[]; format: string; status: 'waiting' | 'playing' | 'finished'; winnerId?: string; startedAt: number; replay?: unknown }>,
  musicQueue: [] as Array<{ id: string; title: string; url: string; requestedBy: string; status: 'queued' | 'playing' }>,
  scenes: [] as Array<{ id: string; name: string; elements: SceneElement[]; order_index: number }>,
  lobbyLink: '',
}


const joinSchema = z.object({ id: z.string().min(1).max(80), name: z.string().trim().min(1).max(40) })
const matchSchema = z.object({ gameId: z.string().min(1), gameName: z.string().min(1).max(80), playerIds: z.array(z.string()).length(2), format: z.enum(['BO3','BO5','BO7','FIRST_TO_20']) })
const musicSchema = z.object({ title: z.string().max(100).optional(), url: z.string().url(), requestedBy: z.string().max(40).default('chat') })

function eloUpdate(ratingA: number, ratingB: number, aWon: boolean) {
  const expectedA = 1 / (1 + 10 ** ((ratingB - ratingA) / 400))
  const expectedB = 1 - expectedA
  return {
    a: Math.round(ratingA + 32 * ((aWon ? 1 : 0) - expectedA)),
    b: Math.round(ratingB + 32 * ((aWon ? 0 : 1) - expectedB)),
  }
}

app.get('/api/health', (_, res) => res.json({ ok: true, service: 'twitch-studio', database: db ? 'turso' : 'memory', timestamp: Date.now() }))
app.get('/api/state', (_, res) => res.json(state))
app.get('/api/games', (_, res) => res.json({ count: 50, games: Array.from({ length: 50 }, (_, i) => ({ id: `game-${i + 1}`, name: `Arena Game ${i + 1}`, category: ['board','action','memory','reflex','strategy'][i % 5] })) }))

app.post('/api/players', async (req, res) => {
  const parsed = joinSchema.safeParse(req.body)
  if (!parsed.success) return res.status(400).json({ error: 'invalid_player', issues: parsed.error.issues })
  const now = Date.now()
  let player = state.players.find(p => p.id === parsed.data.id)
  if (player) { player.name = parsed.data.name; player.status = 'ready'; player.lastSeen = now }
  else { player = { id: parsed.data.id, name: parsed.data.name, elo: 1200, wins: 0, losses: 0, status: 'ready', lastSeen: now }; state.players.push(player) }
  if (db) await db.execute({ sql: 'INSERT INTO players(id,name,elo,wins,losses,updated_at) VALUES(?,?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET name=excluded.name,elo=excluded.elo,updated_at=excluded.updated_at', args: [player.id, player.name, player.elo, player.wins, player.losses, new Date().toISOString()] })
  io.emit('players:update', state.players)
  res.json(player)
})

app.post('/api/matches', async (req, res) => {
  const parsed = matchSchema.safeParse(req.body)
  if (!parsed.success) return res.status(400).json({ error: 'invalid_match', issues: parsed.error.issues })
  const match = { id: randomUUID(), gameId: parsed.data.gameId, gameName: parsed.data.gameName, playerIds: parsed.data.playerIds, format: parsed.data.format, status: 'waiting' as const, startedAt: Date.now() }
  state.matches.push(match)
  if (db) await db.execute({ sql: 'INSERT INTO matches(id,game_id,player_ids,format,status,started_at) VALUES(?,?,?,?,?,?)', args: [match.id, match.gameId, JSON.stringify(match.playerIds), match.format, match.status, new Date(match.startedAt).toISOString()] })
  io.emit('match:update', match)
  res.status(201).json(match)
})

app.post('/api/matches/:id/result', async (req, res) => {
  const match = state.matches.find(m => m.id === req.params.id)
  if (!match) return res.status(404).json({ error: 'match_not_found' })
  const parsed = z.object({ winnerId: z.string(), replay: z.unknown().optional() }).safeParse(req.body)
  if (!parsed.success) return res.status(400).json({ error: 'invalid_result' })
  if (!match.playerIds.includes(parsed.data.winnerId)) return res.status(400).json({ error: 'winner_not_in_match' })
  match.status = 'finished'; match.winnerId = parsed.data.winnerId; match.replay = parsed.data.replay
  const [a, b] = match.playerIds.map(id => state.players.find(p => p.id === id)).filter(Boolean) as typeof state.players
  if (a && b) { const result = eloUpdate(a.elo, b.elo, a.id === parsed.data.winnerId); a.elo = result.a; b.elo = result.b; a.wins += a.id === parsed.data.winnerId ? 1 : 0; a.losses += a.id === parsed.data.winnerId ? 0 : 1; b.wins += b.id === parsed.data.winnerId ? 1 : 0; b.losses += b.id === parsed.data.winnerId ? 0 : 1 }
  if (db) await db.execute({ sql: 'UPDATE matches SET winner_id=?,status=?,replay_json=?,finished_at=? WHERE id=?', args: [parsed.data.winnerId, 'finished', JSON.stringify(parsed.data.replay ?? null), new Date().toISOString(), match.id] })
  io.emit('match:finished', match); io.emit('players:update', state.players)
  res.json(match)
})

app.post('/api/music', async (req, res) => {
  const parsed = musicSchema.safeParse(req.body)
  if (!parsed.success) return res.status(400).json({ error: 'invalid_song', issues: parsed.error.issues })
  const url = new URL(parsed.data.url)
  if (!['youtube.com','www.youtube.com','youtu.be','m.youtube.com','music.youtube.com'].includes(url.hostname)) return res.status(400).json({ error: 'youtube_url_required' })
  const song = { id: randomUUID(), title: parsed.data.title ?? 'YouTube Request', url: parsed.data.url, requestedBy: parsed.data.requestedBy, status: 'queued' as const }
  state.musicQueue.push(song)
  if (db) await db.execute({ sql: 'INSERT INTO music_queue(id,title,url,requested_by,status,created_at) VALUES(?,?,?,?,?,?)', args: [song.id, song.title, song.url, song.requestedBy, song.status, new Date().toISOString()] })
  io.emit('music:queue', state.musicQueue)
  res.status(201).json(song)
})

app.delete('/api/music/:id', (req, res) => { state.musicQueue = state.musicQueue.filter(song => song.id !== req.params.id); io.emit('music:queue', state.musicQueue); res.status(204).end() })

// Scene Management
app.get('/api/scenes', async (_, res) => {
  if (db) {
    const result = await db.execute('SELECT * FROM scenes ORDER BY order_index ASC')
    const scenes = result.rows.map(row => ({
      id: row.id as string,
      name: row.name as string,
      elements: JSON.parse(row.elements_json as string),
      order_index: row.order_index as number
    }))
    state.scenes = scenes
  }
  res.json(state.scenes)
})

app.post('/api/scenes', async (req, res) => {
  const parsed = sceneSchema.safeParse(req.body)
  if (!parsed.success) return res.status(400).json({ error: 'invalid_scene', issues: parsed.error.issues })
  const scene = { ...parsed.data, order_index: parsed.data.order_index ?? state.scenes.length }
  state.scenes.push(scene)
  if (db) {
    await db.execute({
      sql: 'INSERT INTO scenes(id, name, elements_json, order_index, updated_at) VALUES(?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET name=excluded.name, elements_json=excluded.elements_json, order_index=excluded.order_index, updated_at=excluded.updated_at',
      args: [scene.id, scene.name, JSON.stringify(scene.elements), scene.order_index, new Date().toISOString()]
    })
  }
  io.emit('scenes:update', state.scenes)
  res.status(201).json(scene)
})

app.delete('/api/scenes/:id', async (req, res) => {
  state.scenes = state.scenes.filter(s => s.id !== req.params.id)
  if (db) await db.execute({ sql: 'DELETE FROM scenes WHERE id = ?', args: [req.params.id] })
  io.emit('scenes:update', state.scenes)
  res.status(204).end()
})


app.get('/api/twitch/status', (_, res) => res.json({ authenticated: Boolean(process.env.TWITCH_ACCESS_TOKEN), channel: process.env.TWITCH_CHANNEL ? '[configured]' : null }))
app.get('/api/twitch/login', (req, res) => {
  if (!process.env.TWITCH_CLIENT_ID || !req.query.redirect_uri) return res.status(400).json({ error: 'twitch_oauth_not_configured' })
  const redirectUri = String(req.query.redirect_uri)
  const scopes = 'channel:read:stream_status channel:manage:broadcast chat:read chat:edit'
  res.redirect(`https://id.twitch.tv/oauth2/authorize?client_id=${encodeURIComponent(process.env.TWITCH_CLIENT_ID)}&redirect_uri=${encodeURIComponent(redirectUri)}&response_type=code&scope=${encodeURIComponent(scopes)}`)
})

app.post('/api/twitch/callback', async (req, res) => {
  const parsed = z.object({ code: z.string().min(1), redirectUri: z.string().url() }).safeParse(req.body)
  if (!parsed.success) return res.status(400).json({ error: 'invalid_callback' })
  if (!process.env.TWITCH_CLIENT_ID || !process.env.TWITCH_CLIENT_SECRET) return res.status(503).json({ error: 'twitch_oauth_not_configured' })
  const response = await fetch('https://id.twitch.tv/oauth2/token', { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ client_id: process.env.TWITCH_CLIENT_ID, client_secret: process.env.TWITCH_CLIENT_SECRET, code: parsed.data.code, grant_type: 'authorization_code', redirect_uri: parsed.data.redirectUri }) })
  if (!response.ok) return res.status(response.status).json({ error: 'twitch_token_exchange_failed' })
  const payload = await response.json() as { access_token: string }
  process.env.TWITCH_ACCESS_TOKEN = payload.access_token
  res.json({ authenticated: true })
})

io.on('connection', socket => {
  socket.emit('studio:state', state)
  socket.on('heartbeat', ({ id }) => { const player = state.players.find(p => p.id === id); if (player) { player.lastSeen = Date.now(); if (player.status === 'inactive') player.status = 'ready' } })
  socket.on('chat:message', message => io.emit('chat:message', message))
  socket.on('disconnect', () => undefined)
})

const inactivityTimer = setInterval(() => {
  const cutoff = Date.now() - Number(process.env.PLAYER_INACTIVITY_MS ?? 300000)
  let changed = false
  for (const player of state.players) if (player.status !== 'playing' && player.lastSeen < cutoff) { player.status = 'inactive'; changed = true }
  if (changed) io.emit('players:update', state.players)
}, 15000)

const port = Number(process.env.PORT || 8787)
if (process.env.NODE_ENV === 'production') {
  const buildPath = path.join(process.cwd(), 'dist')
  if (existsSync(buildPath)) {
    app.use(express.static(buildPath))
    app.use((req, res, next) => { if (req.method === 'GET' && req.accepts('html')) res.sendFile(path.join(buildPath, 'index.html')); else next() })
  }
}

httpServer.listen(port, () => { console.log(`Twitch Studio server listening on ${port}`) })
process.on('SIGTERM', () => { clearInterval(inactivityTimer); httpServer.close(() => process.exit(0)) })
