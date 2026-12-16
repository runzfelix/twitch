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

async function api(path: string) {
  const response = await fetch(`${base}${path}`)
  const body = await response.json()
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
