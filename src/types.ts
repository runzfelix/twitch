import type { GameAction, GameStateBase, GameView } from './engine/types.ts'

export type SceneElementType =
  | 'camera'
  | 'microphone'
  | 'screen'
  | 'chat'
  | 'timer'
  | 'music'
  | 'label'
  | 'video'
  | 'image'
  | 'browser'

export interface SceneSettings {
  text?: string
  color?: string
  fontSize?: number
  src?: string
  url?: string
  seconds?: number
  preset?: 'bars' | 'circle' | 'wave'
  cropX?: number
  cropY?: number
  cropW?: number
  cropH?: number
  [key: string]: unknown
}

export interface SceneElement {
  id: string
  type: SceneElementType
  x: number
  y: number
  w: number
  h: number
  rotation: number
  opacity: number
  zIndex: number
  locked: boolean
  visible: boolean
  settings: SceneSettings
}

export interface Scene {
  id: string
  name: string
  elements: SceneElement[]
  order_index?: number
}

export type PlayerStatus = 'ready' | 'playing' | 'inactive'
export type MatchFormat = 'BO3' | 'BO5' | 'BO7' | 'FIRST_TO_20'
export type GameCategory = 'board' | 'action' | 'memory' | 'reflex' | 'strategy'

export interface Player {
  id: string
  name: string
  elo: number
  wins: number
  losses: number
  status: PlayerStatus
  lastSeen: number
}

export interface Match {
  id: string
  gameId: string
  gameName: string
  playerIds: string[]
  format: MatchFormat
  status: 'waiting' | 'playing' | 'finished'
  winnerId?: string
  startedAt: number
  finishedAt?: number
  replay?: unknown
  gameState?: GameStateBase
}

export interface Song {
  id: string
  title: string
  url: string
  requestedBy: string
  status: 'queued' | 'playing'
}

export interface Challenge {
  id: string
  fromId: string
  toId: string
  gameId: string
  gameName: string
  format: MatchFormat
  status: 'pending' | 'accepted' | 'declined'
  createdAt: number
}

export interface ChatMessage {
  id: string
  playerId?: string
  name: string
  text: string
  timestamp: number
}

export interface Game {
  id: string
  name: string
  category: GameCategory
  description: string
  minPlayers: number
  maxPlayers: number
}

export interface StudioState {
  players: Player[]
  matches: Match[]
  musicQueue: Song[]
  scenes: Scene[]
  challenges: Challenge[]
  lobbyLink: string
  liveScene?: Scene | null
  chat?: ChatMessage[]
  arena?: ArenaSnapshot
}

export interface ArenaPlayerInfo {
  id: string
  name: string
}

export interface ArenaLeaderboardEntry {
  id: string
  name: string
  wins: number
  draws: number
  losses: number
  games: number
}

export interface ArenaMatchSummary {
  matchId: string
  round: number
  gameId: string
  gameName: string
  winnerId?: string
  winnerName?: string
  draw: boolean
  resultText: string
  finishedAt: number
  turns: number
}

export interface ArenaSnapshot {
  enabled: boolean
  running: boolean
  matchId: string
  round: number
  gameId: string
  gameName: string
  gameCategory: GameCategory
  gameIndex: number
  gameCount: number
  playerIds: string[]
  players: ArenaPlayerInfo[]
  viewerId: string
  gameState: GameStateBase
  view: GameView
  status: 'playing' | 'finished'
  winnerId?: string
  winnerName?: string
  draw?: boolean
  resultText: string
  turn: number
  actionCount: number
  lastAction?: { playerId: string; action: GameAction; at: number }
  startedAt: number
  finishedAt?: number
  lastMoveAt: number
  stepMs: number
  totalMatches: number
  totalTurns: number
  errors: number
  lastError?: string
  leaderboard: ArenaLeaderboardEntry[]
  history: ArenaMatchSummary[]
  upcoming: Array<{ gameId: string; gameName: string }>
  music?: ArenaMusicInfo
}

export interface ArenaMusicInfo {
  playing: Song | null
  upcoming: Song[]
}

export type StreamState =
  | 'not_configured'
  | 'unavailable'
  | 'stopped'
  | 'starting'
  | 'live'
  | 'reconnecting'

export interface StreamStatus {
  configured: boolean
  available: boolean
  live: boolean
  state: StreamState
  autostart: boolean
  startedAt?: number
  uptimeSeconds?: number
  restarts: number
  lastError?: string
  resolution: string
  fps: number
  bitrate: string
  pageUrl?: string
  missing: string[]
}

export interface AudioStatus {
  available: boolean
  url?: string
  clients: number
  state: 'idle' | 'resolving' | 'playing' | 'error'
  songId?: string
  songTitle?: string
  lastError?: string
  ytDlpAvailable: boolean
  ffmpegAvailable: boolean
}

export interface TwitchChatStatus {
  configured: boolean
  connected: boolean
  joined: boolean
  channel: string | null
  username: string | null
  messagesSent: number
  commandsHandled: number
  lastError?: string
}

export interface TwitchStatus {
  authenticated: boolean
  configured: boolean
  channel: string | null
  chat?: TwitchChatStatus
  stream?: StreamStatus
}

export interface PlayerProfile {
  player: Player
  history: Array<{ matchId: string; gameName: string; won: boolean; finishedAt: number }>
}
