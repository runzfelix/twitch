import { spawn } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import { once } from 'node:events'
import { setTimeout as sleep } from 'node:timers/promises'

const rootDir = process.cwd()
const port = 21000 + Math.floor(Math.random() * 1000)
const base = `http://127.0.0.1:${port}`
const argSeconds = process.argv.find((arg) => arg.startsWith('--seconds='))
const durationMs = Math.max(
  5_000,
  argSeconds
    ? Number(argSeconds.slice('--seconds='.length)) * 1000
    : Number(process.env.SOAK_MS ?? 60_000),
)

function serverRssMb(pid: number | undefined): number | null {
  if (!pid) return null
  try {
    const statusPath = `/proc/${pid}/status`
    if (!existsSync(statusPath)) return null
    const match = readFileSync(statusPath, 'utf8').match(/^VmRSS:\s+(\d+)\s+kB$/m)
    return match ? Math.round(Number(match[1]) / 1024) : null
  } catch {
    return null
  }
}

async function main() {
  const env = {
    ...process.env,
    PORT: String(port),
    NODE_ENV: 'test',
    ARENA_STEP_MS: process.env.ARENA_STEP_MS ?? '1100',
    RATE_LIMIT_MAX: '100000',
    AUTO_STREAM: 'false',
    TWITCH_STREAM_KEY: '',
    TWITCH_BOT_OAUTH_TOKEN: '',
    TWITCH_BOT_TOKEN: '',
    TWITCH_BOT_USERNAME: '',
    TWITCH_CHANNEL: '',
    TWITCH_ACCESS_TOKEN: '',
    ADMIN_TOKEN: '',
  }
  delete env.TURSO_DATABASE_URL
  delete env.TURSO_AUTH_TOKEN
  const child = spawn(process.execPath, ['--import', 'tsx', 'server.ts'], {
    cwd: rootDir,
    env,
    stdio: ['ignore', 'pipe', 'pipe'],
  })
  let output = ''
  child.stdout?.on('data', (chunk) => {
    output += String(chunk)
  })
  child.stderr?.on('data', (chunk) => {
    output += String(chunk)
  })

  let started = false
  const startDeadline = Date.now() + 20_000
  while (Date.now() < startDeadline) {
    try {
      const response = await fetch(`${base}/api/health`)
      if (response.ok) {
        started = true
        break
      }
    } catch {
      // wait for server
    }
    await sleep(150)
  }
  if (!started) throw new Error(`Server did not start:\n${output}`)

  const startedAt = Date.now()
  const first = await (await fetch(`${base}/api/arena`)).json()
  let last = first
  let checks = 0
  let failures = 0
  let peakRss = serverRssMb(child.pid) ?? 0
  const seenGames = new Set<string>([first.gameId])

  console.log(
    `[soak] ${Math.round(durationMs / 1000)}s soak test on :${port} (ARENA_STEP_MS=${env.ARENA_STEP_MS})`,
  )

  while (Date.now() - startedAt < durationMs) {
    await sleep(Math.min(5000, Math.max(500, durationMs / 4)))
    try {
      const healthResponse = await fetch(`${base}/api/health`)
      const health = await healthResponse.json()
      const arena = await (await fetch(`${base}/api/arena`)).json()
      checks += 1
      seenGames.add(arena.gameId)
      if (!healthResponse.ok || !health.ok || health.arena.errors !== 0 || arena.errors !== 0) {
        failures += 1
      }
      if (arena.round < last.round) failures += 1
      last = arena
      const rss = serverRssMb(child.pid)
      if (rss) peakRss = Math.max(peakRss, rss)
      const elapsed = Math.round((Date.now() - startedAt) / 1000)
      console.log(
        `[soak] t=${elapsed}s checks=${checks} round=${arena.round} game=${arena.gameId} matches=${arena.totalMatches} turns=${arena.totalTurns} errors=${arena.errors} rss=${rss ?? '?'}MB`,
      )
    } catch (error) {
      failures += 1
      console.error('[soak] check failed:', error instanceof Error ? error.message : error)
    }
  }

  child.kill('SIGTERM')
  await Promise.race([once(child, 'exit'), sleep(3000)])
  if (child.exitCode === null) child.kill('SIGKILL')

  console.log(
    `[soak] done: checks=${checks} gamesSeen=${seenGames.size}/50 matches=${last.totalMatches} turns=${last.totalTurns} errors=${last.errors} peakRss=${peakRss}MB failures=${failures}`,
  )
  if (failures > 0 || last.errors > 0) process.exitCode = 1
}

main().catch((error) => {
  console.error('[soak] fatal:', error)
  process.exitCode = 1
})
