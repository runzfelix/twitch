import test from 'node:test'
import assert from 'node:assert/strict'
import { eloUpdate, expectedScore } from '../elo.ts'
import { GAMES, findGame } from '../games.ts'

test('expectedScore is symmetric and 0.5 for equal ratings', () => {
  assert.equal(expectedScore(1200, 1200), 0.5)
  assert.ok(Math.abs(expectedScore(1400, 1200) + expectedScore(1200, 1400) - 1) < 1e-12)
})

test('eloUpdate awards points to the winner and conserves total rating', () => {
  const result = eloUpdate(1200, 1200, true)
  assert.equal(result.a, 1216)
  assert.equal(result.b, 1184)
  assert.equal(result.a + result.b, 2400)

  const upset = eloUpdate(1000, 1400, true)
  assert.ok(upset.a > 1000)
  assert.ok(upset.b < 1400)
  assert.equal(upset.a + upset.b, 2400)
})

test('eloUpdate gives fewer points for a win against a much lower rated player', () => {
  const favoriteWin = eloUpdate(1600, 1200, true)
  const underdogWin = eloUpdate(1200, 1600, true)
  assert.ok(underdogWin.a - 1200 > favoriteWin.a - 1600)
})

test('games catalog contains exactly 50 unique games across five categories', () => {
  assert.equal(GAMES.length, 50)
  assert.equal(new Set(GAMES.map((game) => game.id)).size, 50)
  assert.equal(new Set(GAMES.map((game) => game.name)).size, 50)
  const categories = new Set(GAMES.map((game) => game.category))
  assert.deepEqual([...categories].sort(), ['action', 'board', 'memory', 'reflex', 'strategy'])
  for (const game of GAMES) {
    assert.ok(game.description.length > 10)
    assert.ok(game.minPlayers >= 1)
    assert.ok(game.maxPlayers >= game.minPlayers)
  }
})

test('findGame resolves catalog ids and rejects unknown ids', () => {
  const first = GAMES[0]
  assert.deepEqual(findGame(first.id), first)
  assert.equal(findGame('does-not-exist'), undefined)
})
