import {
  botAccuracy,
  cloneState,
  createRng,
  formatDuration,
  nextPlayerId,
  pick,
  randomInt,
} from './helpers.ts'
import type { GameAction, GameEngine, GameStateBase } from './types.ts'

function normalizePlayers(playerIds: string[]): string[] {
  return playerIds.length >= 2 ? playerIds.slice(0, 2) : [playerIds[0] ?? 'player-1', 'bot']
}

// ---------------------------------------------------------------------------
// Grid target games (arcade adaptations): Asteroids, Breakout, Space Invaders,
// Brick Blaster, Whack A Mole, Target Rush, Aim Trainer, Catch The Light
// ---------------------------------------------------------------------------
interface TargetState extends GameStateBase {
  rows: number
  cols: number
  targetIndex: number
  scores: Record<string, number>
  roundsPerPlayer: number
  attempts: Record<string, number>
  hits: Record<string, number>
  targetSymbol: string
  backgroundSymbol: string
  lastHit?: string
}

export interface TargetConfig {
  id: string
  name: string
  category: 'action' | 'reflex'
  description: string
  rules: string[]
  rows: number
  cols: number
  targetSymbol: string
  backgroundSymbol: string
  roundsPerPlayer: number
}

function relocateTarget(
  current: number,
  total: number,
  rng: () => number,
): number {
  if (total <= 1) return 0
  let next = randomInt(rng, 0, total - 1)
  let guard = 0
  while (next === current && guard < 12) {
    next = randomInt(rng, 0, total - 1)
    guard += 1
  }
  if (next === current) next = (current + 1) % total
  return next
}

export function createGridTargetEngine(config: TargetConfig): GameEngine<TargetState> {
  const total = config.rows * config.cols
  const totalTurns = config.roundsPerPlayer * 2

  return {
    id: config.id,
    name: config.name,
    category: config.category,
    description: config.description,
    rules: config.rules,
    createInitialState(playerIds, options) {
      const players = normalizePlayers(playerIds)
      const rng = createRng((options?.seed ?? 1) + 307)
      return {
        gameId: config.id,
        status: 'playing',
        playerIds: players,
        currentPlayerId: players[0],
        turn: 0,
        seed: options?.seed ?? 1,
        difficulty: options?.difficulty ?? 'normal',
        rows: config.rows,
        cols: config.cols,
        targetIndex: randomInt(rng, 0, total - 1),
        scores: { [players[0]]: 0, [players[1]]: 0 },
        roundsPerPlayer: config.roundsPerPlayer,
        attempts: { [players[0]]: 0, [players[1]]: 0 },
        hits: { [players[0]]: 0, [players[1]]: 0 },
        targetSymbol: config.targetSymbol,
        backgroundSymbol: config.backgroundSymbol,
      }
    },
    getView(state, viewerId) {
      const cells = Array.from({ length: total }, (_, index) => ({
        id: String(index),
        label: index === state.targetIndex ? state.targetSymbol : state.backgroundSymbol,
        disabled:
          state.status !== 'playing' ||
          (viewerId !== undefined && viewerId !== state.currentPlayerId),
        tone: index === state.targetIndex ? ('danger' as const) : ('muted' as const),
      }))
      const [a, b] = state.playerIds
      return {
        kind: 'grid',
        columns: state.cols,
        cells,
        aspect: 'square',
        prompt:
          state.message ||
          `Triff ${state.targetSymbol} so schnell und präzise wie möglich!`,
        status:
          state.status === 'finished'
            ? state.draw
              ? 'Unentschieden!'
              : 'Runde beendet!'
            : `Zug ${state.turn + 1}/${totalTurns} · ${state.playerIds.indexOf(state.currentPlayerId) === 0 ? 'Spieler 1' : 'Spieler 2'} ist dran`,
        stats: [
          { label: 'Spieler 1', value: `${state.scores[a] ?? 0} Treffer` },
          { label: 'Spieler 2', value: `${state.scores[b] ?? 0} Treffer` },
        ],
        progress: { current: state.turn, total: totalTurns },
      }
    },
    applyAction(state, playerId, action) {
      if (state.status !== 'playing') return { state, error: 'Das Spiel ist bereits beendet.' }
      if (playerId !== state.currentPlayerId) return { state, error: 'Du bist nicht am Zug.' }
      if (action.type !== 'cell' || typeof action.id !== 'string') {
        return { state, error: 'Ungültiges Ziel.' }
      }
      const index = Number(action.id)
      if (!Number.isInteger(index) || index < 0 || index >= total) {
        return { state, error: 'Ziel existiert nicht.' }
      }
      const next = cloneState(state)
      const hit = index === next.targetIndex
      next.attempts[playerId] = (next.attempts[playerId] ?? 0) + 1
      if (hit) {
        next.hits[playerId] = (next.hits[playerId] ?? 0) + 1
        next.scores[playerId] = (next.scores[playerId] ?? 0) + 1
        next.message = `Treffer! ${config.targetSymbol} getroffen.`
        next.lastHit = playerId
      } else {
        next.message = 'Daneben!'
        next.lastHit = undefined
      }
      const rng = createRng(next.seed + next.turn * 97 + 5)
      next.targetIndex = relocateTarget(next.targetIndex, total, rng)
      next.turn += 1
      const turnsForPlayer = (pid: string) => state.playerIds.indexOf(pid) === 0
      const [p1, p2] = next.playerIds
      const done =
        (next.attempts[p1] ?? 0) >= next.roundsPerPlayer &&
        (next.attempts[p2] ?? 0) >= next.roundsPerPlayer
      if (done) {
        next.status = 'finished'
        const s1 = next.scores[p1] ?? 0
        const s2 = next.scores[p2] ?? 0
        if (s1 === s2) next.draw = true
        else next.winnerId = s1 > s2 ? p1 : p2
        next.message = next.draw ? 'Unentschieden!' : `${s1 > s2 ? 'Spieler 1' : 'Spieler 2'} gewinnt!`
      } else {
        // Alternate players evenly, even if the first player runs out of attempts.
        const other = nextPlayerId(next.playerIds, playerId)
        const otherAttempts = next.attempts[other] ?? 0
        if (turnsForPlayer(playerId) && otherAttempts < next.roundsPerPlayer) {
          next.currentPlayerId = other
        } else if (!turnsForPlayer(playerId) && (next.attempts[p1] ?? 0) < next.roundsPerPlayer) {
          next.currentPlayerId = p1
        } else {
          next.currentPlayerId = other
        }
      }
      return { state: next }
    },
    botMove(state, playerId) {
      if (state.status !== 'playing' || playerId !== state.currentPlayerId) return null
      const rng = createRng(state.seed + state.turn * 173 + 29)
      if (rng() < botAccuracy(state.difficulty)) {
        return { type: 'cell', id: String(state.targetIndex) }
      }
      let wrong = randomInt(rng, 0, total - 1)
      if (wrong === state.targetIndex) wrong = (wrong + 1) % total
      return { type: 'cell', id: String(wrong) }
    },
    getResult(state) {
      if (state.status !== 'finished') return null
      return { winnerId: state.winnerId, draw: state.draw, reason: state.message }
    },
  }
}

// ---------------------------------------------------------------------------
// Reaction duel: Reaction Tap, Quick Draw
// ---------------------------------------------------------------------------
interface ReactionState extends GameStateBase {
  roundsPerPlayer: number
  attempts: Record<string, number>
  times: Record<string, number[]>
  promptStartedAt: number
  lastReaction?: number
  buttonLabel: string
}

export function createReactionEngine(config: {
  id: string
  name: string
  description: string
  rules: string[]
  buttonLabel: string
  roundsPerPlayer?: number
}): GameEngine<ReactionState> {
  const roundsPerPlayer = config.roundsPerPlayer ?? 5
  const totalTurns = roundsPerPlayer * 2

  const average = (times: number[]) =>
    times.length === 0 ? 0 : times.reduce((sum, value) => sum + value, 0) / times.length

  return {
    id: config.id,
    name: config.name,
    category: 'reflex',
    description: config.description,
    rules: config.rules,
    createInitialState(playerIds, options) {
      const players = normalizePlayers(playerIds)
      return {
        gameId: config.id,
        status: 'playing',
        playerIds: players,
        currentPlayerId: players[0],
        turn: 0,
        seed: options?.seed ?? 1,
        difficulty: options?.difficulty ?? 'normal',
        roundsPerPlayer,
        attempts: { [players[0]]: 0, [players[1]]: 0 },
        times: { [players[0]]: [], [players[1]]: [] },
        promptStartedAt: Date.now(),
        buttonLabel: config.buttonLabel,
      }
    },
    getView(state) {
      const [a, b] = state.playerIds
      const avgA = average(state.times[a] ?? [])
      const avgB = average(state.times[b] ?? [])
      return {
        kind: 'choice',
        prompt: `${state.playerIds.indexOf(state.currentPlayerId) === 0 ? 'Spieler 1' : 'Spieler 2'}: ${config.buttonLabel}`,
        hint: 'Die Zeit läuft ab dem Moment, in dem die Runde erscheint.',
        options: [
          {
            id: 'react',
            label: config.buttonLabel,
            disabled: state.status !== 'playing',
            action: { type: 'react' },
            tone: 'danger' as const,
          },
        ],
        status:
          state.status === 'finished'
            ? state.draw
              ? 'Unentschieden!'
              : 'Reaktionsduell beendet!'
            : state.lastReaction
              ? `Letzte Reaktion: ${formatDuration(state.lastReaction)}`
              : state.message || 'Bereit?',
        progress: { current: state.turn, total: totalTurns },
        stats: [
          { label: 'Spieler 1 Ø', value: state.times[a]?.length ? formatDuration(avgA) : '—' },
          { label: 'Spieler 2 Ø', value: state.times[b]?.length ? formatDuration(avgB) : '—' },
        ],
      }
    },
    applyAction(state, playerId, action) {
      if (state.status !== 'playing') return { state, error: 'Das Spiel ist bereits beendet.' }
      if (playerId !== state.currentPlayerId) return { state, error: 'Du bist nicht am Zug.' }
      if (action.type !== 'react') return { state, error: 'Ungültige Aktion.' }
      const next = cloneState(state)
      const measured =
        typeof action.reactionMs === 'number' && Number.isFinite(action.reactionMs)
          ? Math.max(0, Math.round(action.reactionMs))
          : Math.max(0, Date.now() - state.promptStartedAt)
      next.times[playerId] = [...(next.times[playerId] ?? []), measured]
      next.attempts[playerId] = (next.attempts[playerId] ?? 0) + 1
      next.lastReaction = measured
      next.turn += 1
      const [p1, p2] = next.playerIds
      if (
        (next.attempts[p1] ?? 0) >= roundsPerPlayer &&
        (next.attempts[p2] ?? 0) >= roundsPerPlayer
      ) {
        next.status = 'finished'
        const avg1 = average(next.times[p1] ?? [])
        const avg2 = average(next.times[p2] ?? [])
        if (Math.abs(avg1 - avg2) < 0.5) next.draw = true
        else next.winnerId = avg1 < avg2 ? p1 : p2
        next.message = next.draw ? 'Unentschieden!' : 'Schnellster Spieler gewinnt!'
      } else {
        next.currentPlayerId = nextPlayerId(next.playerIds, playerId)
        next.message = `Reaktion: ${formatDuration(measured)}`
        next.promptStartedAt = Date.now()
      }
      return { state: next }
    },
    botMove(state, playerId) {
      if (state.status !== 'playing' || playerId !== state.currentPlayerId) return null
      const rng = createRng(state.seed + state.turn * 41 + 11)
      const base =
        state.difficulty === 'easy' ? 420 : state.difficulty === 'hard' ? 190 : 290
      const jitter = randomInt(rng, -70, 140)
      return { type: 'react', reactionMs: Math.max(90, base + jitter) }
    },
    getResult(state) {
      if (state.status !== 'finished') return null
      return { winnerId: state.winnerId, draw: state.draw, reason: state.message }
    },
  }
}

// ---------------------------------------------------------------------------
// Typing Sprint (input based)
// ---------------------------------------------------------------------------
interface TypingState extends GameStateBase {
  roundsPerPlayer: number
  attempts: Record<string, number>
  correct: Record<string, number>
  totalTime: Record<string, number>
  word: string
  promptStartedAt: number
}

const TYPING_WORDS = [
  'arena', 'stream', 'lobby', 'pixel', 'elite', 'taktik', 'blitz', 'queen',
  'level', 'fokus', 'speed', 'punkt', 'match', 'sieg', 'chat', 'bühne',
]

export function createTypingEngine(config: {
  id: string
  name: string
  description: string
  rules: string[]
  roundsPerPlayer?: number
}): GameEngine<TypingState> {
  const roundsPerPlayer = config.roundsPerPlayer ?? 5
  const totalTurns = roundsPerPlayer * 2
  const pickWord = (seed: number, turn: number) => {
    const rng = createRng(seed + turn * 313 + 67)
    return pick(TYPING_WORDS, rng)
  }
  return {
    id: config.id,
    name: config.name,
    category: 'reflex',
    description: config.description,
    rules: config.rules,
    createInitialState(playerIds, options) {
      const players = normalizePlayers(playerIds)
      const seed = options?.seed ?? 1
      return {
        gameId: config.id,
        status: 'playing',
        playerIds: players,
        currentPlayerId: players[0],
        turn: 0,
        seed,
        difficulty: options?.difficulty ?? 'normal',
        roundsPerPlayer,
        attempts: { [players[0]]: 0, [players[1]]: 0 },
        correct: { [players[0]]: 0, [players[1]]: 0 },
        totalTime: { [players[0]]: 0, [players[1]]: 0 },
        word: pickWord(seed, 0),
        promptStartedAt: Date.now(),
      }
    },
    getView(state) {
      const [a, b] = state.playerIds
      return {
        kind: 'input',
        prompt: `Tippe dieses Wort fehlerfrei: „${state.word}“`,
        hint: state.message || undefined,
        inputPlaceholder: 'Wort eingeben und Enter drücken…',
        status:
          state.status === 'finished'
            ? state.draw
              ? 'Unentschieden!'
              : 'Tipp-Duell beendet!'
            : state.message
              ? `${state.message} · Zug ${state.turn + 1}/${totalTurns}`
              : `Zug ${state.turn + 1}/${totalTurns}`,
        progress: { current: state.turn, total: totalTurns },
        stats: [
          {
            label: 'Spieler 1',
            value: `${state.correct[a] ?? 0} richtig · ${formatDuration(state.totalTime[a] ?? 0)}`,
          },
          {
            label: 'Spieler 2',
            value: `${state.correct[b] ?? 0} richtig · ${formatDuration(state.totalTime[b] ?? 0)}`,
          },
        ],
      }
    },
    applyAction(state, playerId, action) {
      if (state.status !== 'playing') return { state, error: 'Das Spiel ist bereits beendet.' }
      if (playerId !== state.currentPlayerId) return { state, error: 'Du bist nicht am Zug.' }
      if (action.type !== 'input' || typeof action.value !== 'string') {
        return { state, error: 'Ungültige Eingabe.' }
      }
      const next = cloneState(state)
      const elapsed =
        typeof action.reactionMs === 'number' && Number.isFinite(action.reactionMs)
          ? Math.max(0, Math.round(action.reactionMs))
          : Math.max(0, Date.now() - state.promptStartedAt)
      const isCorrect = action.value.trim().toLowerCase() === state.word.toLowerCase()
      next.attempts[playerId] = (next.attempts[playerId] ?? 0) + 1
      if (isCorrect) next.correct[playerId] = (next.correct[playerId] ?? 0) + 1
      next.totalTime[playerId] = (next.totalTime[playerId] ?? 0) + elapsed
      next.turn += 1
      next.message = isCorrect
        ? `Richtig in ${formatDuration(elapsed)}!`
        : `Falsch – gesucht war „${state.word}“.`
      const [p1, p2] = next.playerIds
      if (
        (next.attempts[p1] ?? 0) >= roundsPerPlayer &&
        (next.attempts[p2] ?? 0) >= roundsPerPlayer
      ) {
        next.status = 'finished'
        const c1 = next.correct[p1] ?? 0
        const c2 = next.correct[p2] ?? 0
        const t1 = next.totalTime[p1] ?? 0
        const t2 = next.totalTime[p2] ?? 0
        if (c1 === c2 && Math.abs(t1 - t2) < 20) next.draw = true
        else if (c1 > c2 || (c1 === c2 && t1 < t2)) next.winnerId = p1
        else next.winnerId = p2
        next.message = next.draw ? 'Unentschieden!' : 'Tipp-Duell beendet!'
      } else {
        next.currentPlayerId = nextPlayerId(next.playerIds, playerId)
        next.word = pickWord(next.seed, next.turn)
        next.promptStartedAt = Date.now()
      }
      return { state: next }
    },
    botMove(state, playerId) {
      if (state.status !== 'playing' || playerId !== state.currentPlayerId) return null
      const rng = createRng(state.seed + state.turn * 59 + 3)
      const wrongChance = state.difficulty === 'easy' ? 0.35 : state.difficulty === 'hard' ? 0.05 : 0.18
      const word =
        rng() < wrongChance ? state.word.slice(0, -1) + 'x' : state.word
      const base = 420 + state.word.length * 65
      const jitter = randomInt(rng, -80, 180)
      return { type: 'input', value: word, reactionMs: Math.max(150, base + jitter) }
    },
    getResult(state) {
      if (state.status !== 'finished') return null
      return { winnerId: state.winnerId, draw: state.draw, reason: state.message }
    },
  }
}

export type { GameAction, GameEngine, GameStateBase }
