import type { Client } from '@libsql/client'

export type SceneElement = {
  id: string
  type: 'camera' | 'microphone' | 'screen' | 'chat' | 'timer' | 'music' | 'label' | 'video' | 'image' | 'browser'
  x: number
  y: number
  w: number
  h: number
  rotation: number
  opacity: number
  zIndex: number
  locked: boolean
  visible: boolean
  settings: Record<string, any>
}

export type PersistedScene = {
  id: string
  name: string
  elements: SceneElement[]
  order_index: number
}

export async function createDatabase(): Promise<Client | null> {
  if (!process.env.TURSO_DATABASE_URL) return null
  try {
    // Loaded lazily so local development works without native libsql bindings.
    const { createClient } = await import('@libsql/client')
    return createClient({
      url: process.env.TURSO_DATABASE_URL,
      authToken: process.env.TURSO_AUTH_TOKEN,
    })
  } catch (error) {
    console.warn(
      '[db] Turso client unavailable, falling back to in-memory state:',
      error instanceof Error ? error.message : error,
    )
    return null
  }
}

export async function initializeDatabase(db: Client | null) {
  if (!db) return
  await db.batch([
    // Core Entities
    `CREATE TABLE IF NOT EXISTS users (id TEXT PRIMARY KEY, username TEXT UNIQUE, email TEXT, created_at TEXT NOT NULL)`,
    `CREATE TABLE IF NOT EXISTS twitch_accounts (id TEXT PRIMARY KEY, user_id TEXT NOT NULL, twitch_id TEXT UNIQUE NOT NULL, access_token TEXT, refresh_token TEXT, scope TEXT, expires_at INTEGER, FOREIGN KEY(user_id) REFERENCES users(id))`,

    // Player & Elo
    `CREATE TABLE IF NOT EXISTS players (id TEXT PRIMARY KEY, user_id TEXT, name TEXT NOT NULL, elo INTEGER NOT NULL DEFAULT 1200, wins INTEGER NOT NULL DEFAULT 0, losses INTEGER NOT NULL DEFAULT 0, avatar_url TEXT, updated_at TEXT NOT NULL, FOREIGN KEY(user_id) REFERENCES users(id))`,
    `CREATE TABLE IF NOT EXISTS elo_history (id INTEGER PRIMARY KEY AUTOINCREMENT, player_id TEXT NOT NULL, elo_change INTEGER NOT NULL, new_elo INTEGER NOT NULL, match_id TEXT, created_at TEXT NOT NULL, FOREIGN KEY(player_id) REFERENCES players(id))`,

    // Matches & Games
    `CREATE TABLE IF NOT EXISTS matches (id TEXT PRIMARY KEY, game_id TEXT NOT NULL, player_ids TEXT NOT NULL, format TEXT NOT NULL, winner_id TEXT, status TEXT NOT NULL, replay_json TEXT, started_at TEXT NOT NULL, finished_at TEXT)`,
    `CREATE TABLE IF NOT EXISTS match_turns (id INTEGER PRIMARY KEY AUTOINCREMENT, match_id TEXT NOT NULL, turn_number INTEGER NOT NULL, player_id TEXT NOT NULL, move_json TEXT NOT NULL, timestamp TEXT NOT NULL, FOREIGN KEY(match_id) REFERENCES matches(id))`,

    // Studio & Layouts
    `CREATE TABLE IF NOT EXISTS scenes (id TEXT PRIMARY KEY, name TEXT NOT NULL, elements_json TEXT NOT NULL, order_index INTEGER DEFAULT 0, updated_at TEXT NOT NULL)`,

    // Music
    `CREATE TABLE IF NOT EXISTS music_queue (id TEXT PRIMARY KEY, title TEXT NOT NULL, url TEXT NOT NULL, requested_by TEXT NOT NULL, status TEXT NOT NULL, created_at TEXT NOT NULL)`,

    // Streams
    `CREATE TABLE IF NOT EXISTS stream_sessions (id TEXT PRIMARY KEY, user_id TEXT NOT NULL, title TEXT, category TEXT, status TEXT NOT NULL, started_at TEXT NOT NULL, ended_at TEXT, FOREIGN KEY(user_id) REFERENCES users(id))`,

    // Audit & Logs
    `CREATE TABLE IF NOT EXISTS audit_events (id INTEGER PRIMARY KEY AUTOINCREMENT, type TEXT NOT NULL, payload_json TEXT, created_at TEXT NOT NULL)`,
  ], 'write')
}
