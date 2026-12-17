import type {
  ArenaSnapshot,
  AudioStatus,
  Challenge,
  Game,
  GameCategory,
  Match,
  MatchFormat,
  Player,
  PlayerProfile,
  Scene,
  Song,
  StreamStatus,
  StudioState,
  TwitchStatus,
} from '../types'

const rawBase = import.meta.env.VITE_STUDIO_SERVER as string | undefined
export const API_BASE = (rawBase ?? '').replace(/\/$/, '')
export const SOCKET_URL = API_BASE || undefined

const ERROR_LABELS: Record<string, string> = {
  invalid_player: 'Der Spielername ist ungültig.',
  invalid_match: 'Die Match-Daten sind ungültig.',
  invalid_scene: 'Die Szenendaten sind ungültig.',
  invalid_song: 'Die Song-Daten sind ungültig.',
  invalid_challenge: 'Die Herausforderung ist ungültig.',
  invalid_result: 'Das Ergebnis ist ungültig.',
  invalid_action: 'Dieser Spielzug ist ungültig.',
  player_not_in_match: 'Du gehörst nicht zu diesem Match.',
  game_engine_not_found: 'Für dieses Spiel ist keine Engine verfügbar.',
  invalid_callback: 'Der Twitch-Callback ist ungültig.',
  invalid_json: 'Die Anfrage enthält ungültiges JSON.',
  youtube_url_required: 'Es sind nur YouTube-URLs erlaubt.',
  player_not_found: 'Spieler nicht gefunden.',
  game_not_found: 'Spiel nicht gefunden.',
  match_not_found: 'Match nicht gefunden.',
  match_already_finished: 'Dieses Match ist bereits abgeschlossen.',
  same_player_not_allowed: 'Du kannst dich nicht selbst herausfordern.',
  winner_not_in_match: 'Der Gewinner gehört nicht zu diesem Match.',
  challenge_not_found: 'Herausforderung nicht gefunden.',
  challenge_already_resolved: 'Die Herausforderung wurde bereits beantwortet.',
  song_not_found: 'Song nicht gefunden.',
  twitch_oauth_not_configured: 'Twitch OAuth ist nicht konfiguriert (Client-ID/Secret fehlen).',
  invalid_redirect_uri: 'Die Redirect-URI ist ungültig.',
  twitch_token_exchange_failed: 'Der Twitch-Token-Austausch ist fehlgeschlagen.',
  twitch_scope_missing:
    'Dem Twitch-Token fehlen Chat-Rechte (chat:read und chat:edit). Bitte erneut mit Chat-Berechtigungen anmelden.',
  twitch_unreachable: 'Twitch ist aktuell nicht erreichbar.',
  forbidden: 'Admin-Token fehlt oder ist falsch.',
  streaming_unavailable: 'Streaming ist auf dem Server nicht verfügbar.',
  chat_unavailable: 'Twitch-Chat ist auf dem Server nicht verfügbar.',
  rate_limited: 'Zu viele Anfragen. Bitte warte kurz.',
  not_found: 'Ressource nicht gefunden.',
  internal_error: 'Interner Serverfehler.',
}

export function errorMessage(error: unknown): string {
  if (error instanceof Error) return error.message
  return 'Unbekannter Fehler.'
}

async function request<T>(path: string, options: RequestInit = {}): Promise<T> {
  const headers = new Headers(options.headers)
  if (options.body !== undefined && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json')
  }
  let response: Response
  try {
    response = await fetch(`${API_BASE}${path}`, { ...options, headers })
  } catch {
    throw new Error('Server nicht erreichbar. Läuft das Backend auf Port 8787?')
  }
  if (!response.ok) {
    let code = ''
    let message = ''
    try {
      const data = (await response.json()) as { error?: string; message?: string }
      code = data.error ?? ''
      message = data.message ?? ''
    } catch {
      // ignore parsing errors
    }
    throw new Error(
      message || ERROR_LABELS[code] || (code || `Anfrage fehlgeschlagen (${response.status}).`),
    )
  }
  if (response.status === 204) return undefined as T
  return (await response.json()) as T
}

function post<T>(path: string, body: unknown): Promise<T> {
  return request<T>(path, { method: 'POST', body: JSON.stringify(body) })
}

export const api = {
  health: () => request<{ ok: boolean; database: string }>('/api/health'),
  getState: () => request<StudioState>('/api/state'),
  getArena: () => request<ArenaSnapshot>('/api/arena'),
  getGames: () =>
    request<{ count: number; categories: GameCategory[]; games: Game[] }>('/api/games'),
  getPlayer: (id: string) => request<PlayerProfile>(`/api/players/${encodeURIComponent(id)}`),
  joinPlayer: (id: string, name: string) => post<Player>('/api/players', { id, name }),
  createMatch: (payload: {
    gameId: string
    gameName: string
    playerIds: [string, string]
    format: MatchFormat
  }) => post<Match>('/api/matches', payload),
  reportResult: (id: string, winnerId: string, replay?: unknown) =>
    post<Match>(`/api/matches/${encodeURIComponent(id)}/result`, { winnerId, replay }),
  applyMatchAction: (
    id: string,
    playerId: string,
    action: { type: string; [key: string]: unknown },
  ) =>
    post<Match>(`/api/matches/${encodeURIComponent(id)}/action`, { playerId, action }),
  createChallenge: (payload: {
    fromId: string
    toId: string
    gameId: string
    format: MatchFormat
  }) => post<Challenge>('/api/challenges', payload),
  respondChallenge: (id: string, accept: boolean) =>
    post<{ challenge: Challenge; match?: Match }>(
      `/api/challenges/${encodeURIComponent(id)}/respond`,
      { accept },
    ),
  queueSong: (payload: { title?: string; url: string; requestedBy: string }) =>
    post<Song>('/api/music', payload),
  playSong: (id: string) => post<Song>(`/api/music/${encodeURIComponent(id)}/play`, {}),
  deleteSong: (id: string) =>
    request<void>(`/api/music/${encodeURIComponent(id)}`, { method: 'DELETE' }),
  getScenes: () => request<Scene[]>('/api/scenes'),
  saveScene: (scene: Scene) => post<Scene>('/api/scenes', scene),
  deleteScene: (id: string) =>
    request<void>(`/api/scenes/${encodeURIComponent(id)}`, { method: 'DELETE' }),
  getLiveScene: () => request<{ scene: Scene | null }>('/api/live/scene'),
  setLiveScene: (scene: Scene | null) =>
    post<{ scene: Scene | null }>('/api/live/scene', { scene }),
  audioStatus: () => request<AudioStatus>('/api/audio/status'),
  audioTest: () => post<{ ok: boolean; message: string }>('/api/audio/test', {}),
  twitchStatus: () => request<TwitchStatus>('/api/twitch/status'),
  twitchCallback: (code: string, redirectUri: string) =>
    post<{ authenticated: boolean }>('/api/twitch/callback', { code, redirectUri }),
  streamStatus: () => request<StreamStatus>('/api/stream/status'),
  streamStart: (adminToken?: string) =>
    request<StreamStatus>('/api/stream/start', {
      method: 'POST',
      headers: adminToken ? { 'x-admin-token': adminToken } : undefined,
      body: '{}',
    }),
  streamStop: (adminToken?: string) =>
    request<StreamStatus>('/api/stream/stop', {
      method: 'POST',
      headers: adminToken ? { 'x-admin-token': adminToken } : undefined,
      body: '{}',
    }),
  chatStatus: () => request<import('../types').TwitchChatStatus>('/api/chat/status'),
}
