import type { GameCategory } from '../types.ts'
import {
  botAccuracy,
  cloneState,
  createRng,
  nextPlayerId,
  otherPlayerId,
  pick,
  pickWrong,
  shuffle,
  winnerFromScores,
} from './helpers.ts'
import type {
  ChoiceQuestion,
  Difficulty,
  GameAction,
  GameEngine,
  GameResult,
  GameStateBase,
  GameView,
} from './types.ts'

function normalizePlayers(playerIds: string[]): string[] {
  return playerIds.length >= 2 ? playerIds.slice(0, 2) : [playerIds[0] ?? 'player-1', 'bot']
}

// ---------------------------------------------------------------------------
// Line games: Tic Tac Toe, Vier gewinnt, Connect Five
// ---------------------------------------------------------------------------
interface LineState extends GameStateBase {
  board: Array<string | null>
  cols: number
  rows: number
  winLength: number
  gravity: boolean
  symbols: [string, string]
}

interface LineConfig {
  id: string
  name: string
  category: 'board'
  description: string
  rules: string[]
  cols: number
  rows: number
  winLength: number
  gravity: boolean
  symbols: [string, string]
}

function lineIndex(cols: number, row: number, col: number): number {
  return row * cols + col
}

function checkLineWin(board: Array<string | null>, cols: number, rows: number, winLength: number, symbol: string) {
  const directions = [
    [1, 0],
    [0, 1],
    [1, 1],
    [1, -1],
  ]
  for (let r = 0; r < rows; r += 1) {
    for (let c = 0; c < cols; c += 1) {
      if (board[lineIndex(cols, r, c)] !== symbol) continue
      for (const [dc, dr] of directions) {
        let count = 1
        for (let step = 1; step < winLength; step += 1) {
          const nr = r + dr * step
          const nc = c + dc * step
          if (nr < 0 || nr >= rows || nc < 0 || nc >= cols) break
          if (board[lineIndex(cols, nr, nc)] !== symbol) break
          count += 1
        }
        if (count >= winLength) return true
      }
    }
  }
  return false
}

export function createLineEngine(config: LineConfig): GameEngine<LineState> {
  const { cols, rows, winLength, gravity, symbols, id, name, category, description, rules } = config

  const findDropRow = (board: Array<string | null>, col: number): number => {
    for (let r = rows - 1; r >= 0; r -= 1) {
      if (board[lineIndex(cols, r, col)] === null) return r
    }
    return -1
  }

  return {
    id,
    name,
    category,
    description,
    rules,
    createInitialState(playerIds, options) {
      const players = normalizePlayers(playerIds)
      return {
        gameId: id,
        status: 'playing',
        playerIds: players,
        currentPlayerId: players[0],
        turn: 0,
        seed: options?.seed ?? 1,
        difficulty: options?.difficulty ?? 'normal',
        board: Array.from({ length: cols * rows }, () => null),
        cols,
        rows,
        winLength,
        gravity,
        symbols,
      }
    },
    getView(state, viewerId) {
      const currentSymbol = symbols[state.playerIds.indexOf(state.currentPlayerId)]
      const cells = []
      for (let r = 0; r < rows; r += 1) {
        for (let c = 0; c < cols; c += 1) {
          const value = state.board[lineIndex(cols, r, c)]
          const isFullColumn = gravity ? findDropRow(state.board, c) === -1 : false
          cells.push({
            id: `${r}-${c}`,
            label: value ?? '',
            disabled:
              state.status !== 'playing' ||
              value !== null ||
              isFullColumn ||
              (viewerId !== undefined && viewerId !== state.currentPlayerId),
            tone: value === symbols[0] ? ('accent' as const) : value === symbols[1] ? ('warning' as const) : ('default' as const),
          })
        }
      }
      const status =
        state.status === 'finished'
          ? state.draw
            ? 'Unentschieden – Brett ist voll.'
            : 'Spiel beendet.'
          : `${state.turn % 2 === 0 ? 'Spieler 1' : 'Spieler 2'} ist am Zug (${currentSymbol})`
      return {
        kind: 'grid',
        columns: cols,
        cells,
        aspect: rows > cols ? 'square' : 'wide',
        prompt: state.message || `Setze ${currentSymbol} – ${winLength} in einer Reihe gewinnt.`,
        status,
        stats: [
          { label: 'Zug', value: String(state.turn + 1) },
          { label: 'Feld', value: `${cols}×${rows}` },
        ],
      }
    },
    applyAction(state, playerId, action) {
      if (state.status !== 'playing') return { state, error: 'Das Spiel ist bereits beendet.' }
      if (playerId !== state.currentPlayerId) return { state, error: 'Du bist nicht am Zug.' }
      if (action.type !== 'cell' || typeof action.id !== 'string') {
        return { state, error: 'Ungültiger Zug.' }
      }
      const [rowPart, colPart] = action.id.split('-')
      const r = Number(rowPart)
      const c = Number(colPart)
      if (!Number.isInteger(r) || !Number.isInteger(c) || r < 0 || r >= rows || c < 0 || c >= cols) {
        return { state, error: 'Feld existiert nicht.' }
      }
      let targetRow = r
      if (gravity) targetRow = findDropRow(state.board, c)
      if (targetRow < 0) return { state, error: 'Diese Spalte ist voll.' }
      const index = lineIndex(cols, targetRow, c)
      if (state.board[index] !== null) return { state, error: 'Dieses Feld ist bereits belegt.' }

      const next = cloneState(state)
      const symbol = symbols[state.playerIds.indexOf(state.currentPlayerId)]
      next.board[index] = symbol
      next.turn += 1
      next.message = ''
      if (checkLineWin(next.board, cols, rows, winLength, symbol)) {
        next.status = 'finished'
        next.winnerId = state.currentPlayerId
        next.message = `${symbol} gewinnt!`
      } else if (next.board.every((cell) => cell !== null)) {
        next.status = 'finished'
        next.draw = true
        next.message = 'Unentschieden – das Brett ist voll.'
      } else {
        next.currentPlayerId = nextPlayerId(next.playerIds, state.currentPlayerId)
      }
      return { state: next }
    },
    botMove(state, playerId) {
      if (state.status !== 'playing' || playerId !== state.currentPlayerId) return null
      const rng = createRng(state.seed + state.turn * 131 + 17)
      const candidates: string[] = []
      for (let r = 0; r < rows; r += 1) {
        for (let c = 0; c < cols; c += 1) {
          if (gravity) {
            if (r !== rows - 1) continue
            const drop = findDropRow(state.board, c)
            if (drop < 0) continue
            candidates.push(`${drop}-${c}`)
          } else {
            if (state.board[lineIndex(cols, r, c)] !== null) continue
            candidates.push(`${r}-${c}`)
          }
        }
      }
      if (candidates.length === 0) return null
      const actionFor = (cellId: string): GameAction => ({ type: 'cell', id: cellId })
      for (const cellId of candidates) {
        const outcome = this.applyAction(state, playerId, actionFor(cellId))
        if (!outcome.error && outcome.state.winnerId === playerId) return actionFor(cellId)
      }
      const opponent = otherPlayerId(state.playerIds, playerId)
      for (const cellId of candidates) {
        const simulated = cloneState(state)
        simulated.currentPlayerId = opponent
        const outcome = this.applyAction(simulated, opponent, actionFor(cellId))
        if (!outcome.error && outcome.state.winnerId === opponent) return actionFor(cellId)
      }
      const center = `${Math.floor(rows / 2)}-${Math.floor(cols / 2)}`
      if (candidates.includes(center) && rng() < 0.7) return actionFor(center)
      return actionFor(pick(candidates, rng))
    },
    getResult(state) {
      if (state.status !== 'finished') return null
      return { winnerId: state.winnerId, draw: state.draw, reason: state.message }
    },
  }
}

// ---------------------------------------------------------------------------
// Memory pairs: Memory Match, Card Recall, Emoji Pairs, Tile Flip, Word Memory
// ---------------------------------------------------------------------------
interface MemoryCard {
  symbol: string
  matched: boolean
}
interface MemoryState extends GameStateBase {
  cards: MemoryCard[]
  revealed: number[]
  scores: Record<string, number>
  cols: number
  rows: number
  mismatches: number
}
interface MemoryConfig {
  id: string
  name: string
  category: 'memory'
  description: string
  rules: string[]
  cols: number
  rows: number
  symbols: string[]
}

export function createMemoryPairsEngine(config: MemoryConfig): GameEngine<MemoryState> {
  const { id, name, category, description, rules, cols, rows, symbols } = config
  const totalPairs = (cols * rows) / 2

  return {
    id,
    name,
    category,
    description,
    rules,
    createInitialState(playerIds, options) {
      const players = normalizePlayers(playerIds)
      const rng = createRng((options?.seed ?? 1) + 733)
      const deck: MemoryCard[] = []
      for (const symbol of symbols.slice(0, totalPairs)) {
        deck.push({ symbol, matched: false }, { symbol, matched: false })
      }
      const shuffled = shuffle(deck, rng)
      return {
        gameId: id,
        status: 'playing',
        playerIds: players,
        currentPlayerId: players[0],
        turn: 0,
        seed: options?.seed ?? 1,
        difficulty: options?.difficulty ?? 'normal',
        cards: shuffled,
        revealed: [],
        scores: { [players[0]]: 0, [players[1]]: 0 },
        cols,
        rows,
        mismatches: 0,
      }
    },
    getView(state, viewerId) {
      const cells = state.cards.map((card, index) => {
        const shown = card.matched || state.revealed.includes(index)
        return {
          id: String(index),
          label: shown ? card.symbol : '?',
          disabled:
            state.status !== 'playing' ||
            card.matched ||
            state.revealed.includes(index) ||
            (viewerId !== undefined && viewerId !== state.currentPlayerId),
          selected: state.revealed.includes(index),
          tone: card.matched ? ('success' as const) : state.revealed.includes(index) ? ('accent' as const) : ('muted' as const),
        }
      })
      const matchedPairs = state.cards.filter((card) => card.matched).length / 2
      const [a, b] = state.playerIds
      return {
        kind: 'grid',
        columns: cols,
        cells,
        aspect: 'square',
        prompt:
          state.message ||
          (state.revealed.length === 1
            ? 'Zweite Karte aufdecken…'
            : 'Zwei Karten aufdecken – ein Paar bringt einen Punkt.'),
        status:
          state.status === 'finished'
            ? state.draw
              ? 'Unentschieden!'
              : 'Alle Paare gefunden.'
            : 'Finde die meisten Paare.',
        stats: [
          { label: 'Spieler 1', value: String(state.scores[a] ?? 0) },
          { label: 'Spieler 2', value: String(state.scores[b] ?? 0) },
          { label: 'Paare', value: `${matchedPairs}/${totalPairs}` },
        ],
      }
    },
    applyAction(state, playerId, action) {
      if (state.status !== 'playing') return { state, error: 'Das Spiel ist bereits beendet.' }
      if (playerId !== state.currentPlayerId) return { state, error: 'Du bist nicht am Zug.' }
      if (action.type !== 'cell' || typeof action.id !== 'string') return { state, error: 'Ungültige Karte.' }
      const index = Number(action.id)
      if (!Number.isInteger(index) || index < 0 || index >= state.cards.length) {
        return { state, error: 'Karte existiert nicht.' }
      }
      const next = cloneState(state)
      if (next.cards[index].matched || next.revealed.includes(index)) {
        return { state, error: 'Diese Karte ist bereits aufgedeckt.' }
      }
      if (next.revealed.length === 2) {
        next.revealed = []
      }
      next.revealed.push(index)
      if (next.revealed.length === 2) {
        const [first, second] = next.revealed
        if (next.cards[first].symbol === next.cards[second].symbol) {
          next.cards[first].matched = true
          next.cards[second].matched = true
          next.scores[playerId] = (next.scores[playerId] ?? 0) + 1
          next.revealed = []
          next.message = 'Paar gefunden – noch einmal!'
        } else {
          next.mismatches += 1
          next.currentPlayerId = nextPlayerId(next.playerIds, playerId)
          next.message = 'Kein Paar – der andere Spieler ist dran.'
        }
      } else {
        next.message = ''
      }
      next.turn += 1
      if (next.cards.every((card) => card.matched)) {
        next.status = 'finished'
        const outcome = winnerFromScores(next.playerIds, next.scores)
        next.winnerId = outcome.winnerId
        next.draw = outcome.draw
        next.message = outcome.draw ? 'Unentschieden!' : 'Alle Paare gefunden!'
      }
      return { state: next }
    },
    botMove(state, playerId) {
      if (state.status !== 'playing' || playerId !== state.currentPlayerId) return null
      let revealed = state.revealed
      if (revealed.length === 2) revealed = []
      if (revealed.length === 1) {
        const first = revealed[0]
        const symbol = state.cards[first].symbol
        const matchIndex = state.cards.findIndex(
          (card, index) => !card.matched && index !== first && card.symbol === symbol,
        )
        if (matchIndex >= 0) return { type: 'cell', id: String(matchIndex) }
      }
      const rng = createRng(state.seed + state.turn * 53)
      const available = state.cards
        .map((card, index) => ({ card, index }))
        .filter(({ card, index }) => !card.matched && !revealed.includes(index))
      if (available.length === 0) return null
      const choice = pick(available, rng)
      return { type: 'cell', id: String(choice.index) }
    },
    getResult(state) {
      if (state.status !== 'finished') return null
      return { winnerId: state.winnerId, draw: state.draw, reason: state.message }
    },
  }
}

// ---------------------------------------------------------------------------
// Sequence memory: Simon Says, Sequence Echo
// ---------------------------------------------------------------------------
interface SequenceState extends GameStateBase {
  symbols: string[]
  sequence: string[]
  input: string[]
  scores: Record<string, number>
  turnsTaken: Record<string, number>
  roundsPerPlayer: number
}

function buildSequence(seed: number, turn: number, length: number, symbols: string[]): string[] {
  const rng = createRng(seed + turn * 977 + 41)
  return Array.from({ length }, () => pick(symbols, rng))
}

export function createSequenceMemoryEngine(config: {
  id: string
  name: string
  description: string
  rules: string[]
  symbols: string[]
  roundsPerPlayer?: number
}): GameEngine<SequenceState> {
  const { id, name, description, rules, symbols } = config
  const roundsPerPlayer = config.roundsPerPlayer ?? 4

  const freshRound = (state: SequenceState, turnNumber: number): string[] => {
    const player = state.currentPlayerId
    const taken = state.turnsTaken[player] ?? 0
    return buildSequence(state.seed, turnNumber, 3 + (taken % 3), symbols)
  }

  const finishIfDone = (state: SequenceState) => {
    if (state.playerIds.every((pid) => (state.turnsTaken[pid] ?? 0) >= roundsPerPlayer)) {
      state.status = 'finished'
      const outcome = winnerFromScores(state.playerIds, state.scores)
      state.winnerId = outcome.winnerId
      state.draw = outcome.draw
      state.message = outcome.draw ? 'Unentschieden!' : 'Sequenz-Duell beendet!'
    }
  }

  return {
    id,
    name,
    category: 'memory',
    description,
    rules,
    createInitialState(playerIds, options) {
      const players = normalizePlayers(playerIds)
      const base: SequenceState = {
        gameId: id,
        status: 'playing',
        playerIds: players,
        currentPlayerId: players[0],
        turn: 0,
        seed: options?.seed ?? 1,
        difficulty: options?.difficulty ?? 'normal',
        symbols,
        sequence: [],
        input: [],
        scores: { [players[0]]: 0, [players[1]]: 0 },
        turnsTaken: { [players[0]]: 0, [players[1]]: 0 },
        roundsPerPlayer,
      }
      base.sequence = freshRound(base, 0)
      return base
    },
    getView(state) {
      const [a, b] = state.playerIds
      const showSequence = state.input.length === 0
      return {
        kind: 'choice',
        prompt: showSequence
          ? `Merke dir die Sequenz: ${state.sequence.join('  ')}`
          : `Gib die Sequenz ein (${state.input.length}/${state.sequence.length}): ${state.input.join(' ')}`,
        hint: 'Nach dem ersten Klick wird die Sequenz ausgeblendet.',
        options: state.symbols.map((symbol) => ({
          id: symbol,
          label: symbol,
          disabled: state.status !== 'playing',
          tone: 'primary' as const,
        })),
        status: state.status === 'finished' ? 'Duell beendet.' : state.message || 'Wiederhole die Sequenz korrekt.',
        progress: {
          current: Math.max(0, state.input.length),
          total: state.sequence.length,
        },
        stats: [
          { label: 'Spieler 1', value: `${state.scores[a] ?? 0} P · ${state.turnsTaken[a] ?? 0}/${roundsPerPlayer}` },
          { label: 'Spieler 2', value: `${state.scores[b] ?? 0} P · ${state.turnsTaken[b] ?? 0}/${roundsPerPlayer}` },
        ],
      }
    },
    applyAction(state, playerId, action) {
      if (state.status !== 'playing') return { state, error: 'Das Spiel ist bereits beendet.' }
      if (playerId !== state.currentPlayerId) return { state, error: 'Du bist nicht am Zug.' }
      if (action.type !== 'choose' || typeof action.id !== 'string') {
        return { state, error: 'Ungültige Auswahl.' }
      }
      if (!state.symbols.includes(action.id)) return { state, error: 'Unbekanntes Symbol.' }
      const next = cloneState(state)
      next.input.push(action.id)
      const current = next.sequence[next.input.length - 1]
      if (current !== action.id) {
        next.turnsTaken[playerId] = (next.turnsTaken[playerId] ?? 0) + 1
        next.message = 'Falsche Sequenz – der andere Spieler ist dran.'
        next.input = []
        next.turn += 1
        next.currentPlayerId = nextPlayerId(next.playerIds, playerId)
        next.sequence = freshRound(next, next.turn)
        finishIfDone(next)
        return { state: next }
      }
      if (next.input.length === next.sequence.length) {
        next.scores[playerId] = (next.scores[playerId] ?? 0) + 1
        next.turnsTaken[playerId] = (next.turnsTaken[playerId] ?? 0) + 1
        next.message = 'Sequenz korrekt! +1 Punkt'
        next.input = []
        next.turn += 1
        next.currentPlayerId = nextPlayerId(next.playerIds, playerId)
        next.sequence = freshRound(next, next.turn)
        finishIfDone(next)
      } else {
        next.message = ''
        next.turn += 1
      }
      return { state: next }
    },
    botMove(state, playerId) {
      if (state.status !== 'playing' || playerId !== state.currentPlayerId) return null
      const expected = state.sequence[state.input.length]
      if (!expected) return null
      return { type: 'choose', id: expected }
    },
    getResult(state) {
      if (state.status !== 'finished') return null
      return { winnerId: state.winnerId, draw: state.draw, reason: state.message }
    },
  }
}

// ---------------------------------------------------------------------------
// Number Grid
// ---------------------------------------------------------------------------
interface NumberGridState extends GameStateBase {
  boards: Record<string, number[]>
  progress: Record<string, number>
  cols: number
  rows: number
}

export function createNumberGridEngine(config: {
  id: string
  name: string
  description: string
  rules: string[]
}): GameEngine<NumberGridState> {
  const cols = 4
  const rows = 4
  const total = cols * rows
  return {
    id: config.id,
    name: config.name,
    category: 'memory',
    description: config.description,
    rules: config.rules,
    createInitialState(playerIds, options) {
      const players = normalizePlayers(playerIds)
      const rng = createRng((options?.seed ?? 1) + 991)
      const boards: Record<string, number[]> = {}
      const progress: Record<string, number> = {}
      for (const pid of players) {
        boards[pid] = shuffle(
          Array.from({ length: total }, (_, index) => index + 1),
          rng,
        )
        progress[pid] = 0
      }
      return {
        gameId: config.id,
        status: 'playing',
        playerIds: players,
        currentPlayerId: players[0],
        turn: 0,
        seed: options?.seed ?? 1,
        difficulty: options?.difficulty ?? 'normal',
        boards,
        progress,
        cols,
        rows,
      }
    },
    getView(state, viewerId) {
      const player = viewerId && state.boards[viewerId] ? viewerId : state.currentPlayerId
      const board = state.boards[player]
      const progress = state.progress[player] ?? 0
      const cells = board.map((value, index) => {
        const cleared = value <= progress
        return {
          id: String(index),
          label: cleared ? '✓' : String(value),
          disabled:
            state.status !== 'playing' ||
            cleared ||
            player !== state.currentPlayerId,
          tone: cleared ? ('success' as const) : ('default' as const),
        }
      })
      const [a, b] = state.playerIds
      return {
        kind: 'grid',
        columns: cols,
        cells,
        aspect: 'square',
        prompt: state.message || `Finde die Zahlen von 1 bis ${total} in Reihenfolge.`,
        status: state.status === 'finished' ? 'Rennen beendet!' : `Nächste Zahl: ${progress + 1}`,
        stats: [
          { label: 'Spieler 1', value: `${state.progress[a] ?? 0}/${total}` },
          { label: 'Spieler 2', value: `${state.progress[b] ?? 0}/${total}` },
        ],
        progress: { current: progress, total },
      }
    },
    applyAction(state, playerId, action) {
      if (state.status !== 'playing') return { state, error: 'Das Spiel ist bereits beendet.' }
      if (playerId !== state.currentPlayerId) return { state, error: 'Du bist nicht am Zug.' }
      if (action.type !== 'cell' || typeof action.id !== 'string') return { state, error: 'Ungültiges Feld.' }
      const index = Number(action.id)
      const board = state.boards[playerId]
      if (!Number.isInteger(index) || index < 0 || index >= board.length) {
        return { state, error: 'Feld existiert nicht.' }
      }
      const next = cloneState(state)
      const expected = (next.progress[playerId] ?? 0) + 1
      const clicked = next.boards[playerId][index]
      if (clicked <= (next.progress[playerId] ?? 0)) {
        return { state, error: 'Diese Zahl ist bereits gefunden.' }
      }
      next.turn += 1
      if (clicked === expected) {
        next.progress[playerId] = expected
        next.message = ''
        if (expected === total) {
          next.status = 'finished'
          next.winnerId = playerId
          next.message = 'Alle Zahlen der Reihe nach gefunden!'
          return { state: next }
        }
      } else {
        next.message = `Falsch – gesucht war ${expected}.`
      }
      next.currentPlayerId = nextPlayerId(next.playerIds, playerId)
      return { state: next }
    },
    botMove(state, playerId) {
      if (state.status !== 'playing' || playerId !== state.currentPlayerId) return null
      const board = state.boards[playerId]
      const expected = (state.progress[playerId] ?? 0) + 1
      const index = board.indexOf(expected)
      if (index < 0) return null
      return { type: 'cell', id: String(index) }
    },
    getResult(state) {
      if (state.status !== 'finished') return null
      return { winnerId: state.winnerId, draw: state.draw, reason: state.message }
    },
  }
}

// ---------------------------------------------------------------------------
// Choice duel engine (used by many knowledge/tactical/reflex-style games)
// ---------------------------------------------------------------------------
export interface ChoiceDuelConfig {
  id: string
  name: string
  category: GameCategory
  description: string
  rules: string[]
  roundsPerPlayer?: number
  question: (context: { seed: number; turn: number; playerIndex: number }) => ChoiceQuestion
}

export interface ChoiceDuelState extends GameStateBase {
  scores: Record<string, number>
  roundsPerPlayer: number
  lastResult?: string
}

export function createChoiceDuelEngine(config: ChoiceDuelConfig): GameEngine<ChoiceDuelState> {
  const roundsPerPlayer = config.roundsPerPlayer ?? 6
  const questionFor = (state: ChoiceDuelState) => {
    const playerIndex = Math.max(0, state.playerIds.indexOf(state.currentPlayerId))
    return config.question({ seed: state.seed, turn: state.turn, playerIndex })
  }
  return {
    id: config.id,
    name: config.name,
    category: config.category,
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
        scores: { [players[0]]: 0, [players[1]]: 0 },
        roundsPerPlayer,
      }
    },
    getView(state) {
      const question = questionFor(state)
      const [a, b] = state.playerIds
      const totalTurns = roundsPerPlayer * state.playerIds.length
      return {
        kind: 'choice',
        prompt: question.prompt,
        hint: question.hint,
        options: question.options.map((option) => ({
          id: option.id,
          label: option.label,
          sublabel: option.sublabel,
          disabled: state.status !== 'playing',
          action: { type: 'choose', id: option.id },
          tone: 'primary' as const,
        })),
        status:
          state.status === 'finished'
            ? state.draw
              ? 'Unentschieden!'
              : 'Duell beendet!'
            : state.lastResult || state.message || 'Triff die richtige Entscheidung.',
        progress: { current: state.turn, total: totalTurns },
        stats: [
          { label: 'Spieler 1', value: `${state.scores[a] ?? 0} P` },
          { label: 'Spieler 2', value: `${state.scores[b] ?? 0} P` },
          { label: 'Runde', value: `${state.turn + 1}/${totalTurns}` },
        ],
      }
    },
    applyAction(state, playerId, action) {
      if (state.status !== 'playing') return { state, error: 'Das Spiel ist bereits beendet.' }
      if (playerId !== state.currentPlayerId) return { state, error: 'Du bist nicht am Zug.' }
      if (action.type !== 'choose' || typeof action.id !== 'string') {
        return { state, error: 'Ungültige Antwort.' }
      }
      const question = questionFor(state)
      const selected = question.options.find((option) => option.id === action.id)
      if (!selected) return { state, error: 'Diese Option existiert nicht.' }
      const correct = action.id === question.correctId
      const next = cloneState(state)
      if (correct) next.scores[playerId] = (next.scores[playerId] ?? 0) + 1
      next.lastResult = correct ? question.successText ?? 'Richtig! +1 Punkt' : 'Leider falsch.'
      next.turn += 1
      const totalTurns = roundsPerPlayer * next.playerIds.length
      if (next.turn >= totalTurns) {
        next.status = 'finished'
        const outcome = winnerFromScores(next.playerIds, next.scores)
        next.winnerId = outcome.winnerId
        next.draw = outcome.draw
        next.message = outcome.draw ? 'Unentschieden!' : 'Duell beendet!'
      } else {
        next.currentPlayerId = nextPlayerId(next.playerIds, playerId)
      }
      return { state: next }
    },
    botMove(state, playerId) {
      if (state.status !== 'playing' || playerId !== state.currentPlayerId) return null
      const question = questionFor(state)
      const rng = createRng(state.seed + state.turn * 211 + 7)
      const accuracy = botAccuracy(state.difficulty)
      const option =
        rng() < accuracy
          ? question.options.find((entry) => entry.id === question.correctId) ?? question.options[0]
          : pickWrong(question.options, question.correctId, rng)
      return { type: 'choose', id: option.id }
    },
    getResult(state) {
      if (state.status !== 'finished') return null
      return { winnerId: state.winnerId, draw: state.draw, reason: state.message }
    },
  }
}

export function makeQuestionFromRng(
  context: { seed: number; turn: number; playerIndex: number },
  builder: (rng: () => number) => ChoiceQuestion,
): ChoiceQuestion {
  const rng = createRng(context.seed + context.turn * 389 + context.playerIndex * 101 + 13)
  return builder(rng)
}

export type { Difficulty, GameResult, GameView }
