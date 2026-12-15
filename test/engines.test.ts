import test from 'node:test'
import assert from 'node:assert/strict'
import { GAMES } from '../games.ts'
import { engineIds, getEngine, getAllEngines } from '../src/engine/index.ts'

test('all 50 catalog games have a matching engine', () => {
  assert.equal(engineIds().length, 50)
  assert.equal(getAllEngines().length, 50)
  for (const game of GAMES) {
    const engine = getEngine(game.id)
    assert.ok(engine, `missing engine for ${game.id} (${game.name})`)
    assert.equal(engine.id, game.id)
    assert.equal(engine.name, game.name)
    assert.equal(engine.category, game.category, `category mismatch for ${game.id}`)
    assert.ok(engine.rules.length >= 2, `rules missing for ${game.id}`)
  }
})

test('typing sprint always shows the next word after a turn', () => {
  const engine = getEngine('game-38')
  assert.ok(engine)
  let state = engine.createInitialState(['h', 'b'], { seed: 7 })
  const firstView = engine.getView(state, 'h')
  const firstWord = firstView.prompt?.match(/„(.+)“/)?.[1]
  assert.ok(firstWord, 'initial typing word missing')
  const outcome = engine.applyAction(state, 'h', { type: 'input', value: firstWord })
  assert.equal(outcome.error, undefined)
  state = outcome.state
  const nextView = engine.getView(state, 'b')
  assert.match(nextView.prompt ?? '', /Tippe dieses Wort fehlerfrei: „.+“/)
  assert.match(nextView.hint ?? '', /Richtig in/)
})

test('every engine can be bot-played to completion deterministically', () => {
  for (const game of GAMES) {
    const engine = getEngine(game.id)
    assert.ok(engine)
    const initial = engine.createInitialState(['p1', 'bot'], { seed: 4242, difficulty: 'normal' })
    let state = initial
    const initialView = engine.getView(state, 'p1')
    assert.ok(initialView.kind)
    assert.ok(initialView.status.length > 0)
    let actions = 0
    const maxActions = 700
    while (state.status === 'playing' && actions < maxActions) {
      const actingPlayer = state.currentPlayerId
      const action = engine.botMove(state, actingPlayer)
      assert.ok(action, `${game.id}: bot returned no action at turn ${actions}`)
      const outcome = engine.applyAction(state, actingPlayer, action)
      assert.equal(outcome.error, undefined, `${game.id}: action failed at turn ${actions}: ${outcome.error}`)
      state = outcome.state
      engine.getView(state, 'p1')
      engine.getView(state, 'bot')
      actions += 1
    }
    assert.equal(state.status, 'finished', `${game.id}: not finished after ${actions} actions`)
    const result = engine.getResult(state)
    assert.ok(result, `${game.id}: missing result`)
    if (result?.winnerId) {
      assert.ok(state.playerIds.includes(result.winnerId), `${game.id}: invalid winner`)
    }
    // Serialized state round-trip keeps working.
    const restored = JSON.parse(JSON.stringify(state))
    assert.equal(engine.getResult(restored)?.winnerId, result?.winnerId)
  }
})
