import test, { after, before } from 'node:test'
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import type { ChildProcess } from 'node:child_process'
import { once } from 'node:events'
import { fileURLToPath } from 'node:url'
import { io } from 'socket.io-client'

const rootDir = fileURLToPath(new URL('..', import.meta.url))
const port = 18000 + Math.floor(Math.random() * 1000)
const base = `http://127.0.0.1:${port}`
let serverProcess: ChildProcess | null = null
let serverOutput = ''

async function api(path: string, options: RequestInit = {}) {
  const response = await fetch(`${base}${path}`, {
    headers: { 'Content-Type': 'application/json' },
    ...options,
  })
  const body = response.status === 204 ? null : await response.json()
  return { status: response.status, body }
}

before(async () => {
  const env = {
    ...process.env,
    PORT: String(port),
    NODE_ENV: 'test',
    AUTO_STREAM: 'false',
    TWITCH_STREAM_KEY: '',
    TWITCH_BOT_OAUTH_TOKEN: '',
    TWITCH_BOT_TOKEN: '',
    TWITCH_BOT_USERNAME: '',
    TWITCH_CHANNEL: '',
    TWITCH_ACCESS_TOKEN: '',
    TWITCH_CLIENT_ID: '',
    TWITCH_CLIENT_SECRET: '',
    PUBLIC_URL: '',
    ADMIN_TOKEN: '',
  }
  delete env.TURSO_DATABASE_URL
  delete env.TURSO_AUTH_TOKEN
  serverProcess = spawn(process.execPath, ['--import', 'tsx', 'server.ts'], {
    cwd: rootDir,
    env,
    stdio: ['ignore', 'pipe', 'pipe'],
  })
  serverProcess.stdout?.on('data', (chunk) => {
    serverOutput += String(chunk)
  })
  serverProcess.stderr?.on('data', (chunk) => {
    serverOutput += String(chunk)
  })

  const deadline = Date.now() + 20_000
  while (Date.now() < deadline) {
    try {
      const response = await fetch(`${base}/api/health`)
      if (response.ok) return
    } catch {
      // server not up yet
    }
    await new Promise((resolve) => setTimeout(resolve, 150))
  }
  throw new Error(`Server did not start in time:\n${serverOutput}`)
})

after(async () => {
  if (!serverProcess) return
  serverProcess.kill('SIGTERM')
  await Promise.race([
    once(serverProcess, 'exit'),
    new Promise((resolve) => setTimeout(resolve, 3000)),
  ])
  if (serverProcess.exitCode === null) serverProcess.kill('SIGKILL')
})

test('health, games catalog, and unknown API routes', async () => {
  const health = await api('/api/health')
  assert.equal(health.status, 200)
  assert.equal(health.body.ok, true)
  assert.equal(health.body.database, 'memory')

  const games = await api('/api/games')
  assert.equal(games.status, 200)
  assert.equal(games.body.count, 50)
  assert.equal(games.body.games.length, 50)
  assert.equal((await api('/api/games/game-1')).body.name, 'Tic Tac Toe')
  assert.equal((await api('/api/games/unknown')).status, 404)
  assert.equal((await api('/api/unknown')).status, 404)
})

test('socket connection emits state and broadcasts chat', async () => {
  const socket = io(base, { transports: ['websocket'] })
  try {
    const state = await new Promise<Record<string, unknown>>((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('state timeout')), 5000)
      socket.on('studio:state', (payload) => {
        clearTimeout(timer)
        resolve(payload as Record<string, unknown>)
      })
    })
    assert.ok(Array.isArray(state.players))

    const messagePromise = new Promise<{ name: string; text: string }>((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('chat timeout')), 5000)
      socket.once('chat:message', (message) => {
        clearTimeout(timer)
        resolve(message as { name: string; text: string })
      })
    })
    socket.emit('chat:message', { name: 'Tester', text: 'Hallo Lobby' })
    const message = await messagePromise
    assert.equal(message.name, 'Tester')
    assert.equal(message.text, 'Hallo Lobby')
  } finally {
    socket.disconnect()
  }
})

test('player join, challenge accept, match result and Elo update', async () => {
  assert.equal(
    (await api('/api/players', { method: 'POST', body: JSON.stringify({ id: '', name: '' }) })).status,
    400,
  )
  const alice = await api('/api/players', {
    method: 'POST',
    body: JSON.stringify({ id: 'p-a', name: 'Alice' }),
  })
  assert.equal(alice.status, 200)
  assert.equal(alice.body.elo, 1200)
  const bob = await api('/api/players', {
    method: 'POST',
    body: JSON.stringify({ id: 'p-b', name: 'Bob' }),
  })
  assert.equal(bob.status, 200)

  const challenge = await api('/api/challenges', {
    method: 'POST',
    body: JSON.stringify({ fromId: 'p-a', toId: 'p-b', gameId: 'game-5', format: 'BO3' }),
  })
  assert.equal(challenge.status, 201)
  assert.equal(challenge.body.status, 'pending')

  const accepted = await api(`/api/challenges/${challenge.body.id}/respond`, {
    method: 'POST',
    body: JSON.stringify({ accept: true }),
  })
  assert.equal(accepted.status, 201)
  assert.equal(accepted.body.match.gameName, 'Reversi')
  assert.equal(accepted.body.match.status, 'playing')

  assert.equal(
    (
      await api(`/api/challenges/${challenge.body.id}/respond`, {
        method: 'POST',
        body: JSON.stringify({ accept: true }),
      })
    ).status,
    409,
  )

  const matchId = accepted.body.match.id
  assert.equal(
    (
      await api(`/api/matches/${matchId}/result`, {
        method: 'POST',
        body: JSON.stringify({ winnerId: 'not-in-match' }),
      })
    ).status,
    400,
  )
  const result = await api(`/api/matches/${matchId}/result`, {
    method: 'POST',
    body: JSON.stringify({ winnerId: 'p-a', replay: { turns: [] } }),
  })
  assert.equal(result.status, 200)
  assert.equal(result.body.status, 'finished')

  assert.equal(
    (
      await api(`/api/matches/${matchId}/result`, {
        method: 'POST',
        body: JSON.stringify({ winnerId: 'p-b' }),
      })
    ).status,
    409,
  )

  const state = await api('/api/state')
  const aliceAfter = state.body.players.find((player: { id: string }) => player.id === 'p-a')
  const bobAfter = state.body.players.find((player: { id: string }) => player.id === 'p-b')
  assert.equal(aliceAfter.elo, 1216)
  assert.equal(aliceAfter.wins, 1)
  assert.equal(bobAfter.elo, 1184)
  assert.equal(bobAfter.losses, 1)

  const profile = await api('/api/players/p-a')
  assert.equal(profile.status, 200)
  assert.equal(profile.body.history.length, 1)
  assert.equal(profile.body.history[0].won, true)
})

test('online match actions are validated server-side and finish with Elo and replay', async () => {
  for (const [id, name] of [['p-c', 'Carla'], ['p-d', 'David']] as const) {
    const joined = await api('/api/players', {
      method: 'POST',
      body: JSON.stringify({ id, name }),
    })
    assert.equal(joined.status, 200)
  }
  const created = await api('/api/matches', {
    method: 'POST',
    body: JSON.stringify({
      gameId: 'game-1',
      gameName: 'Tic Tac Toe',
      playerIds: ['p-c', 'p-d'],
      format: 'BO3',
    }),
  })
  assert.equal(created.status, 201)
  assert.equal(created.body.status, 'playing')
  assert.ok(created.body.gameState)
  assert.equal(created.body.replay.actions.length, 0)
  const matchId = created.body.id

  const action = (playerId: string, body: Record<string, unknown>) =>
    api(`/api/matches/${matchId}/action`, {
      method: 'POST',
      body: JSON.stringify({ playerId, action: body }),
    })

  assert.equal((await action('outsider', { type: 'cell', id: '0-0' })).status, 403)
  assert.equal((await action('p-d', { type: 'cell', id: '0-0' })).status, 400)
  assert.equal((await action('p-c', { type: 'nonsense' })).status, 400)
  assert.equal((await action('p-c', { type: 'cell', id: '9-9' })).status, 400)
  assert.equal(
    (
      await api(`/api/matches/${matchId}/action`, {
        method: 'POST',
        body: JSON.stringify({ playerId: 'p-c', action: { foo: 'bar' } }),
      })
    ).status,
    400,
  )

  const moves: Array<[string, string]> = [
    ['p-c', '0-0'],
    ['p-d', '1-0'],
    ['p-c', '0-1'],
    ['p-d', '1-1'],
    ['p-c', '0-2'],
  ]
  let last
  for (const [playerId, cell] of moves) {
    last = await action(playerId, { type: 'cell', id: cell })
    assert.equal(last.status, 200, JSON.stringify(last.body))
  }
  assert.equal(last?.body.status, 'finished')
  assert.equal(last?.body.winnerId, 'p-c')
  assert.equal(last?.body.gameState.status, 'finished')
  assert.equal(last?.body.replay.actions.length, 5)
  assert.equal(last?.body.replay.gameState.status, 'finished')

  assert.equal((await action('p-c', { type: 'cell', id: '2-2' })).status, 409)
  assert.equal((await api(`/api/matches/${matchId}/action`, { method: 'POST', body: '{}' })).status, 409)

  const state = await api('/api/state')
  const carla = state.body.players.find((player: { id: string }) => player.id === 'p-c')
  const david = state.body.players.find((player: { id: string }) => player.id === 'p-d')
  assert.equal(carla.elo, 1216)
  assert.equal(carla.wins, 1)
  assert.equal(david.elo, 1184)
  assert.equal(david.losses, 1)
  const storedMatch = state.body.matches.find((entry: { id: string }) => entry.id === matchId)
  assert.equal(storedMatch.replay.actions.length, 5)
})

test('music queue validates YouTube URLs and supports play/delete', async () => {
  assert.equal(
    (
      await api('/api/music', {
        method: 'POST',
        body: JSON.stringify({ url: 'https://vimeo.com/123', requestedBy: 'test' }),
      })
    ).status,
    400,
  )
  const queued = await api('/api/music', {
    method: 'POST',
    body: JSON.stringify({
      url: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ',
      title: 'Test Song',
      requestedBy: 'Alice',
    }),
  })
  assert.equal(queued.status, 201)
  assert.equal(queued.body.status, 'playing')

  const second = await api('/api/music', {
    method: 'POST',
    body: JSON.stringify({
      url: 'https://youtu.be/abcdefghijk',
      title: 'Second Song',
      requestedBy: 'Bob',
    }),
  })
  assert.equal(second.status, 201)
  assert.equal(second.body.status, 'queued')

  const played = await api(`/api/music/${second.body.id}/play`, {
    method: 'POST',
    body: '{}',
  })
  assert.equal(played.status, 200)
  assert.equal(played.body.status, 'playing')

  const state = await api('/api/state')
  assert.equal(
    state.body.musicQueue.find((song: { id: string }) => song.id === second.body.id).status,
    'playing',
  )
  assert.equal(
    state.body.musicQueue.find((song: { id: string }) => song.id === queued.body.id).status,
    'queued',
  )
  assert.equal((await api(`/api/music/${queued.body.id}`, { method: 'DELETE' })).status, 204)
  assert.equal((await api(`/api/music/${second.body.id}`, { method: 'DELETE' })).status, 204)
})

test('scene CRUD validates payloads', async () => {
  const scene = {
    id: 'scene-test',
    name: 'Test',
    order_index: 0,
    elements: [
      {
        id: 'el-1',
        type: 'label',
        x: 10,
        y: 20,
        w: 300,
        h: 80,
        rotation: 0,
        opacity: 1,
        zIndex: 0,
        locked: false,
        visible: true,
        settings: { text: 'Hi' },
      },
    ],
  }
  assert.equal(
    (await api('/api/scenes', { method: 'POST', body: JSON.stringify(scene) })).status,
    201,
  )
  assert.equal(
    (await api('/api/scenes')).body.some((entry: { id: string }) => entry.id === 'scene-test'),
    true,
  )
  assert.equal(
    (await api('/api/scenes', { method: 'POST', body: JSON.stringify({ id: 'bad', name: '', elements: [] }) }))
      .status,
    400,
  )
  assert.equal((await api('/api/scenes/scene-test', { method: 'DELETE' })).status, 204)
  assert.equal(
    (await api('/api/scenes')).body.some((entry: { id: string }) => entry.id === 'scene-test'),
    false,
  )
})

test('chat, stream, twitch status and arena music info are exposed', async () => {
  const chat = await api('/api/chat/status')
  assert.equal(chat.status, 200)
  assert.equal(typeof chat.body.configured, 'boolean')
  assert.equal(typeof chat.body.connected, 'boolean')

  const stream = await api('/api/stream/status')
  assert.equal(stream.status, 200)
  assert.equal(typeof stream.body.configured, 'boolean')
  assert.equal(stream.body.live, false)
  assert.ok(['not_configured', 'unavailable', 'stopped'].includes(stream.body.state))

  const twitch = await api('/api/twitch/status')
  assert.equal(twitch.status, 200)
  assert.equal(typeof twitch.body.chat, 'object')
  assert.equal(typeof twitch.body.stream, 'object')

  const arena = await api('/api/arena')
  assert.equal(arena.status, 200)
  assert.ok(arena.body.music)
  assert.ok(Array.isArray(arena.body.music.upcoming))
})
