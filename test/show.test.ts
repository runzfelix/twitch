import test from 'node:test'
import assert from 'node:assert/strict'
import { ArenaDirector } from '../arena.ts'
import { GAMES } from '../games.ts'
import { SHOW_THEMES, getShowTheme } from '../src/show/themes.ts'

test('live show provides 50 unique appearances, one per game', () => {
  assert.equal(SHOW_THEMES.length, 50)
  assert.deepEqual(
    SHOW_THEMES.map((theme) => theme.gameId),
    GAMES.map((game) => game.id),
  )
  assert.equal(new Set(SHOW_THEMES.map((theme) => theme.sceneName)).size, 50)
  assert.equal(new Set(SHOW_THEMES.map((theme) => theme.accent)).size, 50)
  assert.equal(
    new Set(SHOW_THEMES.map((theme) => `${theme.bgFrom}-${theme.bgTo}-${theme.pattern}`)).size,
    50,
  )
  assert.equal(new Set(SHOW_THEMES.map((theme) => theme.pattern)).size, 10)
  assert.equal(getShowTheme('game-38').gameName, 'Typing Sprint')
  assert.equal(getShowTheme('unknown').index, 0)
})

test('arena director continuously cycles all 50 games bot vs bot', () => {
  const director = new ArenaDirector({
    stepMs: 1000,
    enabled: true,
    now: () => 1_700_000_000_000,
  })
  const initial = director.getSnapshot()
  assert.equal(initial.gameCount, 50)
  assert.equal(initial.round, 1)
  assert.equal(initial.leaderboard.length, 6)
  assert.equal(initial.enabled, true)
  assert.equal(initial.running, false)

  const seenGames = new Set<string>()
  let steps = 0
  while (seenGames.size < 50 && steps < 12_000) {
    seenGames.add(director.getDiagnostics().gameId)
    director.step()
    steps += 1
  }

  const snapshot = director.getSnapshot()
  assert.equal(seenGames.size, 50, `only saw ${seenGames.size} games after ${steps} steps`)
  assert.ok(snapshot.round >= 50)
  assert.equal(snapshot.errors, 0, snapshot.lastError)
  assert.equal(snapshot.totalMatches, snapshot.round - 1)
  assert.ok(snapshot.history.length <= 8)
  assert.equal(snapshot.leaderboard.length, 6)
  const totalGames = snapshot.leaderboard.reduce((sum, entry) => sum + entry.games, 0)
  assert.equal(totalGames, snapshot.totalMatches * 2)
  assert.ok(JSON.stringify(snapshot).length < 100_000, 'snapshot must stay bounded')
})

test('12h accelerated soak: 43,200 autonomous ticks stay healthy and bounded', () => {
  let clock = 1_700_000_000_000
  const director = new ArenaDirector({
    stepMs: 1000,
    enabled: true,
    now: () => {
      clock += 1000
      return clock
    },
  })
  const seenGames = new Set<string>()
  const ticks = 43_200 // 12 hours at one server tick per second
  for (let tick = 0; tick < ticks; tick += 1) {
    const diagnostics = director.getDiagnostics()
    seenGames.add(diagnostics.gameId)
    director.step()
  }
  const diagnostics = director.getDiagnostics()
  const snapshot = director.getSnapshot()
  assert.equal(diagnostics.errors, 0, diagnostics.lastError)
  assert.equal(seenGames.size, 50)
  assert.ok(diagnostics.totalMatches > 300, `only ${diagnostics.totalMatches} matches in simulated 12h`)
  assert.ok(diagnostics.totalTurns > 5000)
  assert.equal(snapshot.history.length, 8)
  assert.equal(snapshot.leaderboard.length, 6)
  assert.equal(diagnostics.leaderboardGames, diagnostics.totalMatches * 2)
  assert.ok(JSON.stringify(snapshot).length < 100_000)
})
