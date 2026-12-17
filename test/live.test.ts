import test, { after, before } from 'node:test'
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import type { ChildProcess } from 'node:child_process'
import { once } from 'node:events'
import { fileURLToPath } from 'node:url'
import { io } from 'socket.io-client'
import type { ArenaSnapshot } from '../src/types.ts'

const rootDir = fileURLToPath(new URL('..', import.meta.url))
const port = 19000 + Math.floor(Math.random() * 1000)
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

function sleep(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

async function waitForArenaChange(previous: ArenaSnapshot, timeoutMs = 3000) {
  const deadline = Date.now() + timeoutMs
  while (Date.now() < deadline) {
    const next = (await api('/api/arena')).body as ArenaSnapshot
    if (
      next.round !== previous.round ||
      next.matchId !== previous.matchId ||
      next.actionCount !== previous.actionCount ||
      next.turn !== previous.turn
    ) {
      return next
    }
    await sleep(40)
  }
  throw new Error('arena state did not advance')
}

before(async () => {
  const env = {
    ...process.env,
    PORT: String(port),
    NODE_ENV: 'test',
    ARENA_STEP_MS: '40',
    RATE_LIMIT_MAX: '5000',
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
    LOBBY_URL: base,
    ADMIN_TOKEN: 'test-admin-token',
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
    await sleep(120)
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

test('always-on arena advances on the server with zero connected clients', async () => {
  const health = await api('/api/health')
  assert.equal(health.status, 200)
  assert.equal(health.body.ok, true)
  assert.equal(health.body.arena.running, true)
  assert.equal(health.body.arena.enabled, true)
  assert.equal(health.body.arena.errors, 0)

  const state = await api('/api/state')
  assert.equal(state.status, 200)
  assert.equal(state.body.arena.gameCount, 50)
  assert.equal(state.body.lobbyLink, `${base}/lobby`)
  assert.equal(state.body.arena.leaderboard.length, 6)
  assert.ok(state.body.arena.gameState)
  assert.ok(state.body.arena.view)

  const first = (await api('/api/arena')).body as ArenaSnapshot
  const second = await waitForArenaChange(first)
  assert.notEqual(second.actionCount + second.turn + second.round, first.actionCount + first.turn + first.round)
  assert.equal(second.errors, 0)
})

test('live arena broadcasts socket updates and keeps going after viewer disconnects', async () => {
  const socket = io(base, { transports: ['websocket'] })
  let snapshot: ArenaSnapshot
  try {
    const update = await new Promise<ArenaSnapshot>((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('arena:update timeout')), 5000)
      socket.once('arena:update', (payload: ArenaSnapshot) => {
        clearTimeout(timer)
        resolve(payload)
      })
    })
    snapshot = update
    assert.equal(snapshot.gameCount, 50)
    assert.ok(snapshot.view.status.length > 0)
    assert.ok(JSON.stringify(snapshot).length < 100_000)
  } finally {
    socket.removeAllListeners()
    socket.disconnect()
  }

  const next = await waitForArenaChange(snapshot, 4000)
  assert.ok(next.round >= snapshot.round)
  assert.equal(next.errors, 0)
})

test('health and arena stay responsive after repeated requests without leaks in state', async () => {
  const first = (await api('/api/arena')).body as ArenaSnapshot
  for (let i = 0; i < 12; i += 1) {
    const health = await api('/api/health')
    assert.equal(health.status, 200)
    assert.equal(health.body.ok, true)
  }
  const later = await waitForArenaChange(first, 4000)
  assert.equal(later.errors, 0)
  assert.ok(later.history.length <= 8)
  assert.equal(later.leaderboard.length, 6)
  assert.ok(later.totalMatches >= first.totalMatches)
  assert.ok(later.totalTurns >= first.totalTurns)
})

test('stream and Twitch chat status endpoints are exposed without secrets', async () => {
  const streamStatus = await api('/api/stream/status')
  assert.equal(streamStatus.status, 200)
  assert.equal(streamStatus.body.configured, false)
  assert.equal(streamStatus.body.state, 'not_configured')
  assert.equal(streamStatus.body.live, false)

  const unauthorized = await api('/api/stream/start', { method: 'POST', body: '{}' })
  assert.equal(unauthorized.status, 403)
  assert.equal(unauthorized.body.error, 'forbidden')

  const wrongToken = await api('/api/stream/start', {
    method: 'POST',
    headers: { 'x-admin-token': 'wrong' },
    body: '{}',
  })
  assert.equal(wrongToken.status, 403)

  const started = await api('/api/stream/start', {
    method: 'POST',
    headers: { 'x-admin-token': 'test-admin-token' },
    body: '{}',
  })
  assert.equal(started.status, 200)
  assert.equal(started.body.state, 'not_configured')

  const stopped = await api('/api/stream/stop', {
    method: 'POST',
    headers: { authorization: 'Bearer test-admin-token' },
    body: '{}',
  })
  assert.equal(stopped.status, 200)
  assert.equal(stopped.body.state, 'not_configured')

  const chatStatus = await api('/api/chat/status')
  assert.equal(chatStatus.status, 200)
  assert.equal(chatStatus.body.configured, false)

  const twitch = await api('/api/twitch/status')
  assert.equal(twitch.status, 200)
  assert.equal(twitch.body.stream.state, 'not_configured')
  assert.equal(twitch.body.chat.configured, false)
})

test('arena snapshot exposes current music queue for the live show', async () => {
  const snapshot = await api('/api/arena')
  assert.equal(snapshot.status, 200)
  assert.ok(snapshot.body.music)
  assert.ok(Array.isArray(snapshot.body.music.upcoming))
})

test('stream audio bridge reports availability without secrets', async () => {
  const audio = await api('/api/audio/status')
  assert.equal(audio.status, 200)
  assert.equal(audio.body.available, true)
  assert.match(audio.body.url ?? '', /^tcp:\/\/127\.0\.0\.1:\d+$/)
  assert.equal(audio.body.state, 'idle')
  assert.equal(typeof audio.body.ytDlpAvailable, 'boolean')
  assert.equal(typeof audio.body.ffmpegAvailable, 'boolean')
  const testTone = await api('/api/audio/test', { method: 'POST', body: '{}' })
  assert.equal(testTone.status, 409)
  assert.equal(testTone.body.error, 'audio_test_unavailable')
})

test('live scenes and cropped screen frames are broadcast to /live', async () => {
  const scene = {
    id: 'scene-test-live',
    name: 'Test Live Szene',
    order_index: 0,
    elements: [
      {
        id: 'el-screen-test',
        type: 'screen' as const,
        x: 40,
        y: 40,
        w: 640,
        h: 360,
        rotation: 0,
        opacity: 1,
        zIndex: 1,
        locked: false,
        visible: true,
        settings: { cropX: 10, cropY: 20, cropW: 50, cropH: 50 },
      },
    ],
  }
  const socket = io(base, { transports: ['websocket'] })
  try {
    await new Promise<void>((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('socket connect timeout')), 3000)
      socket.once('connect', () => {
        clearTimeout(timer)
        resolve()
      })
    })
    const sceneLive = new Promise<{ id: string }>((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('scene:live timeout')), 3000)
      const onScene = (payload: { id: string } | null) => {
        if (!payload || payload.id !== scene.id) return
        clearTimeout(timer)
        socket.off('scene:live', onScene)
        resolve(payload)
      }
      socket.on('scene:live', onScene)
    })
    const frameLive = new Promise<{ elementId: string; dataUrl: string }>((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('screen:frame timeout')), 3000)
      const onFrame = (payload: { elementId: string; dataUrl: string }) => {
        if (payload.elementId !== 'el-screen-test') return
        clearTimeout(timer)
        socket.off('screen:frame', onFrame)
        resolve(payload)
      }
      socket.on('screen:frame', onFrame)
    })
    const saved = await api('/api/live/scene', {
      method: 'POST',
      body: JSON.stringify({ scene }),
    })
    assert.equal(saved.status, 200)
    assert.equal(saved.body.scene.id, scene.id)
    const live = await sceneLive
    assert.equal(live.id, scene.id)

    const frame = { elementId: 'el-screen-test', dataUrl: 'data:image/jpeg;base64,AAAA' }
    socket.emit('studio:screen-frame', frame)
    const broadcast = await frameLive
    assert.deepEqual(broadcast, frame)

    const state = await api('/api/state')
    assert.equal(state.body.liveScene.id, scene.id)
    assert.equal(state.body.liveScene.elements[0].settings.cropW, 50)

    const cleared = await api('/api/live/scene', {
      method: 'POST',
      body: JSON.stringify({ scene: null }),
    })
    assert.equal(cleared.status, 200)
    assert.equal(cleared.body.scene, null)

    const invalid = await api('/api/live/scene', {
      method: 'POST',
      body: JSON.stringify({ scene: { id: '', name: '', elements: 'nope' } }),
    })
    assert.equal(invalid.status, 400)
    assert.equal(invalid.body.error, 'invalid_scene')
  } finally {
    socket.removeAllListeners()
    socket.disconnect()
  }
})
