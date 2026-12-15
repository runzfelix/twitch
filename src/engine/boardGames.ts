import { cloneState, createRng, nextPlayerId, otherPlayerId, pick, randomInt, shuffle } from './helpers.ts'
import type { GameAction, GameEngine, GameStateBase } from './types.ts'

function normalizePlayers(playerIds: string[]): string[] {
  return playerIds.length >= 2 ? playerIds.slice(0, 2) : [playerIds[0] ?? 'player-1', 'bot']
}

function coord(r: number, c: number, size: number): string {
  return `${r}-${c}-${size}`
}
function parseCoord(id: string): { r: number; c: number } | null {
  const [r, c] = id.split('-').map(Number)
  if (!Number.isInteger(r) || !Number.isInteger(c)) return null
  return { r, c }
}

// ---------------------------------------------------------------------------
// Reversi
// ---------------------------------------------------------------------------
interface ReversiState extends GameStateBase {
  board: number[]
  scores: Record<string, number>
}

const REVERSI_DIRS = [
  [-1, -1], [-1, 0], [-1, 1], [0, -1], [0, 1], [1, -1], [1, 0], [1, 1],
]

function reversiFlips(board: number[], index: number, color: number): number[] {
  const size = 8
  const r = Math.floor(index / size)
  const c = index % size
  if (board[index] !== 0) return []
  const flips: number[] = []
  for (const [dr, dc] of REVERSI_DIRS) {
    const line: number[] = []
    let nr = r + dr
    let nc = c + dc
    while (nr >= 0 && nr < size && nc >= 0 && nc < size && board[nr * size + nc] === 3 - color) {
      line.push(nr * size + nc)
      nr += dr
      nc += dc
    }
    if (line.length > 0 && nr >= 0 && nr < size && nc >= 0 && nc < size && board[nr * size + nc] === color) {
      flips.push(...line)
    }
  }
  return flips
}

export function createReversiEngine(config: {
  id: string
  name: string
  description: string
  rules: string[]
}): GameEngine<ReversiState> {
  const legalMoves = (board: number[], color: number): number[] => {
    const moves: number[] = []
    for (let index = 0; index < 64; index += 1) {
      if (reversiFlips(board, index, color).length > 0) moves.push(index)
    }
    return moves
  }
  const finish = (state: ReversiState) => {
    state.status = 'finished'
    const [a, b] = state.playerIds
    const black = state.board.filter((value) => value === 1).length
    const white = state.board.filter((value) => value === 2).length
    state.scores = { [a]: black, [b]: white }
    if (black === white) state.draw = true
    else state.winnerId = black > white ? a : b
    state.message = `Schwarz ${black} : ${white} Weiß`
  }
  return {
    id: config.id,
    name: config.name,
    category: 'board',
    description: config.description,
    rules: config.rules,
    createInitialState(playerIds, options) {
      const players = normalizePlayers(playerIds)
      const board = Array.from({ length: 64 }, () => 0)
      board[27] = 1
      board[28] = 2
      board[35] = 2
      board[36] = 1
      return {
        gameId: config.id,
        status: 'playing',
        playerIds: players,
        currentPlayerId: players[0],
        turn: 0,
        seed: options?.seed ?? 1,
        difficulty: options?.difficulty ?? 'normal',
        board,
        scores: { [players[0]]: 2, [players[1]]: 2 },
      }
    },
    getView(state, viewerId) {
      const color = state.playerIds.indexOf(state.currentPlayerId) === 0 ? 1 : 2
      const canAct = state.status === 'playing' && (viewerId === undefined || viewerId === state.currentPlayerId)
      const legal = canAct ? new Set(legalMoves(state.board, color)) : new Set<number>()
      const cells = state.board.map((value, index) => ({
        id: String(index),
        label: value === 1 ? '⚫' : value === 2 ? '⚪' : '',
        disabled: state.status !== 'playing' || !canAct || !legal.has(index),
        highlight: legal.has(index),
        tone: value === 1 ? ('accent' as const) : value === 2 ? ('warning' as const) : ('muted' as const),
      }))
      return {
        kind: 'grid',
        columns: 8,
        cells,
        aspect: 'square',
        prompt: state.message || 'Setze einen Stein, um gegnerische Steine einzukreisen und umzudrehen.',
        status: state.status === 'finished' ? (state.draw ? 'Unentschieden!' : 'Reversi beendet!') : 'Umdrehen lohnt sich.',
        stats: [
          { label: 'Spieler 1 ⚫', value: `${legalMoves(state.board, 1).length} Züge` },
          { label: 'Spieler 2 ⚪', value: `${legalMoves(state.board, 2).length} Züge` },
          { label: 'Stand', value: `${state.board.filter((v) => v === 1).length}:${state.board.filter((v) => v === 2).length}` },
          { label: 'Zug', value: String(state.turn + 1) },
        ],
      }
    },
    applyAction(state, playerId, action) {
      if (state.status !== 'playing') return { state, error: 'Das Spiel ist bereits beendet.' }
      if (playerId !== state.currentPlayerId) return { state, error: 'Du bist nicht am Zug.' }
      if (action.type !== 'cell' || typeof action.id !== 'string') return { state, error: 'Ungültiger Zug.' }
      const index = Number(action.id)
      if (!Number.isInteger(index) || index < 0 || index >= 64) return { state, error: 'Feld existiert nicht.' }
      const color = state.playerIds.indexOf(playerId) === 0 ? 1 : 2
      const flips = reversiFlips(state.board, index, color)
      if (flips.length === 0) return { state, error: 'Dieser Zug ist nicht erlaubt.' }
      const next = cloneState(state)
      next.board[index] = color
      for (const flip of flips) next.board[flip] = color
      next.turn += 1
      next.message = `${flips.length} Stein(e) umgedreht.`
      const opponent = otherPlayerId(next.playerIds, playerId)
      const opponentColor = 3 - color
      if (legalMoves(next.board, opponentColor).length > 0) {
        next.currentPlayerId = opponent
      } else if (legalMoves(next.board, color).length === 0) {
        finish(next)
      } else {
        next.message += ' Gegner muss passen.'
      }
      return { state: next }
    },
    botMove(state, playerId) {
      if (state.status !== 'playing' || playerId !== state.currentPlayerId) return null
      const color = state.playerIds.indexOf(playerId) === 0 ? 1 : 2
      const moves = legalMoves(state.board, color)
      if (moves.length === 0) return null
      const rng = createRng(state.seed + state.turn * 31)
      const scored = moves.map((index) => ({ index, flips: reversiFlips(state.board, index, color).length }))
      scored.sort((left, right) => right.flips - left.flips)
      const top = scored.filter((entry) => entry.flips === scored[0].flips)
      return { type: 'cell', id: String(pick(top, rng).index) }
    },
    getResult(state) {
      if (state.status !== 'finished') return null
      return { winnerId: state.winnerId, draw: state.draw, reason: state.message }
    },
  }
}

// ---------------------------------------------------------------------------
// Draughts: Dame (10x10) and Checkers (8x8)
// ---------------------------------------------------------------------------
interface DraughtsState extends GameStateBase {
  size: number
  board: number[]
  selected?: number
}

interface DraughtMove {
  from: number
  to: number
  captured?: number
}

export function createDraughtsEngine(config: {
  id: string
  name: string
  description: string
  rules: string[]
  size: 8 | 10
  rows: number
}): GameEngine<DraughtsState> {
  const size = config.size
  const total = size * size
  const isDark = (r: number, c: number) => (r + c) % 2 === 1
  const pieceOwner = (value: number): number | null => {
    if (value === 1 || value === 2) return 0
    if (value === 3 || value === 4) return 1
    return null
  }
  const isKing = (value: number) => value === 2 || value === 4

  const rawMoves = (board: number[], from: number): DraughtMove[] => {
    const value = board[from]
    const owner = pieceOwner(value)
    if (owner === null) return []
    const r = Math.floor(from / size)
    const c = from % size
    const result: DraughtMove[] = []
    const forward = owner === 0 ? -1 : 1
    const dirs = isKing(value)
      ? [[-1, -1], [-1, 1], [1, -1], [1, 1]]
      : [[-1, -1], [-1, 1], [1, -1], [1, 1]]
    for (const [dr, dc] of dirs) {
      const nr = r + dr
      const nc = c + dc
      if (nr >= 0 && nr < size && nc >= 0 && nc < size) {
        const to = nr * size + nc
        if (board[to] === 0) {
          if (isKing(value) || dr === forward) result.push({ from, to })
        }
      }
      const mr = r + dr
      const mc = c + dc
      const jr = r + dr * 2
      const jc = c + dc * 2
      if (jr >= 0 && jr < size && jc >= 0 && jc < size) {
        const mid = mr * size + mc
        const to = jr * size + jc
        const midOwner = pieceOwner(board[mid])
        if (midOwner !== null && midOwner !== owner && board[to] === 0) {
          result.push({ from, to, captured: mid })
        }
      }
    }
    return result
  }

  const legalMoves = (state: DraughtsState, playerId: string): DraughtMove[] => {
    const owner = state.playerIds.indexOf(playerId)
    const all: DraughtMove[] = []
    for (let index = 0; index < total; index += 1) {
      if (pieceOwner(state.board[index]) === owner) all.push(...rawMoves(state.board, index))
    }
    const captures = all.filter((move) => move.captured !== undefined)
    return captures.length > 0 ? captures : all
  }

  const applyMoveInternal = (state: DraughtsState, playerId: string, move: DraughtMove): DraughtsState => {
    const next = cloneState(state)
    const owner = next.playerIds.indexOf(playerId)
    let value = next.board[move.from]
    next.board[move.from] = 0
    if (move.captured !== undefined) next.board[move.captured] = 0
    const row = Math.floor(move.to / size)
    const promoteRow = owner === 0 ? 0 : size - 1
    if (!isKing(value) && row === promoteRow) value = owner === 0 ? 2 : 4
    next.board[move.to] = value
    next.turn += 1
    next.selected = undefined
    if (next.turn >= (size === 10 ? 260 : 180)) {
      const countA = next.board.filter((piece) => pieceOwner(piece) === 0).length
      const countB = next.board.filter((piece) => pieceOwner(piece) === 1).length
      next.status = 'finished'
      if (countA === countB) next.draw = true
      else next.winnerId = next.playerIds[countA > countB ? 0 : 1]
      next.message = 'Zuglimit erreicht – Figurenstand entscheidet.'
      return next
    }
    const hasFurtherCapture =
      move.captured !== undefined && rawMoves(next.board, move.to).some((candidate) => candidate.captured !== undefined)
    if (hasFurtherCapture) {
      next.selected = move.to
      next.message = 'Mehrfachsprung möglich – weiter springen!'
      return next
    }
    const opponent = otherPlayerId(next.playerIds, playerId)
    const opponentMoves = legalMoves(next, opponent)
    const opponentPieces = next.board.filter((piece) => pieceOwner(piece) === next.playerIds.indexOf(opponent)).length
    if (opponentPieces === 0 || opponentMoves.length === 0) {
      next.status = 'finished'
      next.winnerId = playerId
      next.message = 'Gegner hat keine Züge mehr – gewonnen!'
    } else {
      next.currentPlayerId = opponent
      next.message = ''
    }
    return next
  }

  return {
    id: config.id,
    name: config.name,
    category: 'board',
    description: config.description,
    rules: config.rules,
    createInitialState(playerIds, options) {
      const players = normalizePlayers(playerIds)
      const board = Array.from({ length: total }, () => 0)
      for (let r = 0; r < config.rows; r += 1) {
        for (let c = 0; c < size; c += 1) {
          if (!isDark(r, c)) continue
          board[r * size + c] = 3
          board[(size - 1 - r) * size + c] = 1
        }
      }
      return {
        gameId: config.id,
        status: 'playing',
        playerIds: players,
        currentPlayerId: players[0],
        turn: 0,
        seed: options?.seed ?? 1,
        difficulty: options?.difficulty ?? 'normal',
        size,
        board,
      }
    },
    getView(state, viewerId) {
      const canAct = state.status === 'playing' && (viewerId === undefined || viewerId === state.currentPlayerId)
      const moves = canAct ? legalMoves(state, state.currentPlayerId) : []
      const targets = new Set(
        state.selected !== undefined ? moves.filter((move) => move.from === state.selected).map((move) => move.to) : [],
      )
      const selectable = new Set(moves.map((move) => move.from))
      const cells = []
      for (let r = 0; r < size; r += 1) {
        for (let c = 0; c < size; c += 1) {
          const index = r * size + c
          const value = state.board[index]
          const owner = pieceOwner(value)
          let label = ''
          if (value === 1) label = '🔴'
          else if (value === 2) label = '👑'
          else if (value === 3) label = '⚫'
          else if (value === 4) label = '👑'
          else if (isDark(r, c)) label = '·'
          const enabled =
            state.status === 'playing' &&
            canAct &&
            ((state.selected === undefined && selectable.has(index)) ||
              state.selected === index ||
              targets.has(index) || selectable.has(index))
          cells.push({
            id: String(index),
            label,
            disabled: !enabled,
            selected: state.selected === index,
            highlight: targets.has(index),
            tone: owner === 0 ? ('accent' as const) : owner === 1 ? ('warning' as const) : ('muted' as const),
          })
        }
      }
      return {
        kind: 'grid',
        columns: size,
        cells,
        aspect: 'square',
        prompt: state.message || (state.selected === undefined ? 'Wähle eine Figur, die ziehen kann.' : 'Wähle ein Zielfeld.'),
        status: state.status === 'finished' ? 'Partie beendet!' : 'Schlagen ist Pflicht, wenn möglich.',
        stats: [
          { label: 'Spieler 1', value: `${state.board.filter((piece) => pieceOwner(piece) === 0).length} Figuren` },
          { label: 'Spieler 2', value: `${state.board.filter((piece) => pieceOwner(piece) === 1).length} Figuren` },
          { label: 'Zug', value: String(state.turn + 1) },
        ],
      }
    },
    applyAction(state, playerId, action) {
      if (state.status !== 'playing') return { state, error: 'Das Spiel ist bereits beendet.' }
      if (playerId !== state.currentPlayerId) return { state, error: 'Du bist nicht am Zug.' }
      if (action.type !== 'cell' || typeof action.id !== 'string') return { state, error: 'Ungültiges Feld.' }
      const index = Number(action.id)
      if (!Number.isInteger(index) || index < 0 || index >= total) return { state, error: 'Feld existiert nicht.' }
      const moves = legalMoves(state, playerId)
      const owner = state.playerIds.indexOf(playerId)
      if (state.selected === undefined) {
        if (pieceOwner(state.board[index]) !== owner) return { state, error: 'Wähle eine eigene Figur.' }
        if (!moves.some((move) => move.from === index)) return { state, error: 'Diese Figur kann nicht ziehen.' }
        const next = cloneState(state)
        next.selected = index
        next.message = ''
        return { state: next }
      }
      if (index === state.selected) {
        const next = cloneState(state)
        next.selected = undefined
        next.message = ''
        return { state: next }
      }
      if (pieceOwner(state.board[index]) === owner) {
        if (!moves.some((move) => move.from === index)) return { state, error: 'Diese Figur kann nicht ziehen.' }
        const next = cloneState(state)
        next.selected = index
        next.message = ''
        return { state: next }
      }
      const move = moves.find((entry) => entry.from === state.selected && entry.to === index)
      if (!move) return { state, error: 'Dieser Zug ist nicht erlaubt.' }
      return { state: applyMoveInternal(state, playerId, move) }
    },
    botMove(state, playerId) {
      if (state.status !== 'playing' || playerId !== state.currentPlayerId) return null
      const moves = legalMoves(state, playerId)
      if (moves.length === 0) return null
      const rng = createRng(state.seed + state.turn * 71 + 5)
      if (state.selected === undefined) {
        const captures = moves.filter((move) => move.captured !== undefined)
        const pool = captures.length > 0 ? captures : moves
        const chosen = pool[randomInt(rng, 0, pool.length - 1)]
        return { type: 'cell', id: String(chosen.from) }
      }
      const fromSelected = moves.filter((move) => move.from === state.selected)
      if (fromSelected.length === 0) return null
      const captures = fromSelected.filter((move) => move.captured !== undefined)
      const pool = captures.length > 0 ? captures : fromSelected
      const chosen = pick(pool, rng)
      return { type: 'cell', id: String(chosen.to) }
    },
    getResult(state) {
      if (state.status !== 'finished') return null
      return { winnerId: state.winnerId, draw: state.draw, reason: state.message }
    },
  }
}

// ---------------------------------------------------------------------------
// Chess Blitz (simplified legal moves, no castling/en passant)
// ---------------------------------------------------------------------------
interface ChessState extends GameStateBase {
  board: Array<string | null>
  selected?: number
  captured: Record<string, string[]>
}

const CHESS_LABELS: Record<string, string> = {
  P: '♙', N: '♘', B: '♗', R: '♖', Q: '♕', K: '♔',
  p: '♟', n: '♞', b: '♝', r: '♜', q: '♛', k: '♚',
}

function chessColor(piece: string): 'w' | 'b' {
  return piece === piece.toUpperCase() ? 'w' : 'b'
}

function chessMoves(board: Array<string | null>, index: number): number[] {
  const piece = board[index]
  if (!piece) return []
  const color = chessColor(piece)
  const type = piece.toLowerCase()
  const r = Math.floor(index / 8)
  const c = index % 8
  const result: number[] = []
  const push = (nr: number, nc: number) => {
    if (nr < 0 || nr >= 8 || nc < 0 || nc >= 8) return false
    const target = board[nr * 8 + nc]
    if (target && chessColor(target) === color) return false
    result.push(nr * 8 + nc)
    return !target
  }
  if (type === 'p') {
    const dir = color === 'w' ? -1 : 1
    const startRow = color === 'w' ? 6 : 1
    const nr = r + dir
    if (nr >= 0 && nr < 8 && !board[nr * 8 + c]) {
      result.push(nr * 8 + c)
      const nr2 = r + dir * 2
      if (r === startRow && !board[nr2 * 8 + c]) result.push(nr2 * 8 + c)
    }
    for (const dc of [-1, 1]) {
      const nc = c + dc
      if (nr >= 0 && nr < 8 && nc >= 0 && nc < 8) {
        const target = board[nr * 8 + nc]
        if (target && chessColor(target) !== color) result.push(nr * 8 + nc)
      }
    }
  } else if (type === 'n') {
    for (const [dr, dc] of [[-2, -1], [-2, 1], [-1, -2], [-1, 2], [1, -2], [1, 2], [2, -1], [2, 1]]) {
      const nr = r + dr
      const nc = c + dc
      if (nr >= 0 && nr < 8 && nc >= 0 && nc < 8) {
        const target = board[nr * 8 + nc]
        if (!target || chessColor(target) !== color) result.push(nr * 8 + nc)
      }
    }
  } else if (type === 'k') {
    for (let dr = -1; dr <= 1; dr += 1) {
      for (let dc = -1; dc <= 1; dc += 1) {
        if (dr === 0 && dc === 0) continue
        const nr = r + dr
        const nc = c + dc
        if (nr >= 0 && nr < 8 && nc >= 0 && nc < 8) {
          const target = board[nr * 8 + nc]
          if (!target || chessColor(target) !== color) result.push(nr * 8 + nc)
        }
      }
    }
  } else {
    const dirs: number[][] = []
    if (type === 'b' || type === 'q') dirs.push([-1, -1], [-1, 1], [1, -1], [1, 1])
    if (type === 'r' || type === 'q') dirs.push([-1, 0], [1, 0], [0, -1], [0, 1])
    for (const [dr, dc] of dirs) {
      let nr = r + dr
      let nc = c + dc
      while (push(nr, nc)) {
        nr += dr
        nc += dc
      }
    }
  }
  return result
}

export function createChessEngine(config: {
  id: string
  name: string
  description: string
  rules: string[]
}): GameEngine<ChessState> {
  const allMoves = (state: ChessState, playerId: string) => {
    const color = state.playerIds.indexOf(playerId) === 0 ? 'w' : 'b'
    const moves: Array<{ from: number; to: number }> = []
    for (let index = 0; index < 64; index += 1) {
      const piece = state.board[index]
      if (!piece || chessColor(piece) !== color) continue
      for (const to of chessMoves(state.board, index)) moves.push({ from: index, to })
    }
    return moves
  }
  const finishByMaterial = (state: ChessState) => {
    const values: Record<string, number> = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 0 }
    const score = (color: 'w' | 'b') =>
      state.board.reduce((sum, piece) => sum + (piece && chessColor(piece) === color ? values[piece.toLowerCase()] : 0), 0)
    const white = score('w')
    const black = score('b')
    state.status = 'finished'
    if (white === black) state.draw = true
    else state.winnerId = state.playerIds[white > black ? 0 : 1]
    state.message = `Materialwert ${white}:${black}`
  }
  return {
    id: config.id,
    name: config.name,
    category: 'board',
    description: config.description,
    rules: config.rules,
    createInitialState(playerIds, options) {
      const players = normalizePlayers(playerIds)
      const layout = 'rnbqkbnrpppppppp................................PPPPPPPPRNBQKBNR'
      return {
        gameId: config.id,
        status: 'playing',
        playerIds: players,
        currentPlayerId: players[0],
        turn: 0,
        seed: options?.seed ?? 1,
        difficulty: options?.difficulty ?? 'normal',
        board: layout.split('').map((char) => (char === '.' ? null : char)),
        captured: { [players[0]]: [], [players[1]]: [] },
      }
    },
    getView(state, viewerId) {
      const canAct = state.status === 'playing' && (viewerId === undefined || viewerId === state.currentPlayerId)
      const color = state.playerIds.indexOf(state.currentPlayerId) === 0 ? 'w' : 'b'
      const targets = new Set(
        canAct && state.selected !== undefined ? chessMoves(state.board, state.selected) : [],
      )
      const cells = state.board.map((piece, index) => {
        const isOwn = Boolean(piece && chessColor(piece) === color)
        const enabled =
          state.status === 'playing' &&
          canAct &&
          (targets.has(index) ||
            (state.selected === undefined && isOwn) ||
            (state.selected === index) ||
            isOwn)
        return {
          id: String(index),
          label: piece ? CHESS_LABELS[piece] ?? piece : '',
          disabled: !enabled,
          selected: state.selected === index,
          highlight: targets.has(index),
          tone: piece ? (chessColor(piece) === 'w' ? ('accent' as const) : ('warning' as const)) : ('muted' as const),
        }
      })
      const [a, b] = state.playerIds
      return {
        kind: 'grid',
        columns: 8,
        cells,
        aspect: 'square',
        prompt: state.message || (state.selected === undefined ? 'Wähle eine Figur.' : 'Wähle ein Zielfeld.'),
        hint: 'Blitz-Variante: König schlagen gewinnt, Rochade und En Passant sind deaktiviert.',
        status: state.status === 'finished' ? 'Partie beendet!' : 'Weiß beginnt · Materialwert entscheidet nach 80 Halbzügen.',
        stats: [
          { label: 'Spieler 1 (Weiß)', value: `${state.captured[a]?.length ?? 0} geschlagen` },
          { label: 'Spieler 2 (Schwarz)', value: `${state.captured[b]?.length ?? 0} geschlagen` },
          { label: 'Halbzüge', value: String(state.turn) },
        ],
      }
    },
    applyAction(state, playerId, action) {
      if (state.status !== 'playing') return { state, error: 'Das Spiel ist bereits beendet.' }
      if (playerId !== state.currentPlayerId) return { state, error: 'Du bist nicht am Zug.' }
      if (action.type !== 'cell' || typeof action.id !== 'string') return { state, error: 'Ungültiges Feld.' }
      const index = Number(action.id)
      if (!Number.isInteger(index) || index < 0 || index >= 64) return { state, error: 'Feld existiert nicht.' }
      const color = state.playerIds.indexOf(playerId) === 0 ? 'w' : 'b'
      const piece = state.board[index]
      if (state.selected === undefined) {
        if (!piece || chessColor(piece) !== color) return { state, error: 'Wähle eine eigene Figur.' }
        if (chessMoves(state.board, index).length === 0) return { state, error: 'Diese Figur hat keine Züge.' }
        const next = cloneState(state)
        next.selected = index
        next.message = ''
        return { state: next }
      }
      if (piece && chessColor(piece) === color) {
        if (chessMoves(state.board, index).length === 0) return { state, error: 'Diese Figur hat keine Züge.' }
        const next = cloneState(state)
        next.selected = index
        next.message = ''
        return { state: next }
      }
      const targets = chessMoves(state.board, state.selected)
      if (!targets.includes(index)) return { state, error: 'Dieser Zug ist nicht erlaubt.' }
      const next = cloneState(state)
      const movingPiece = next.board[state.selected] as string
      const capturedPiece = next.board[index]
      next.board[index] = movingPiece
      next.board[state.selected] = null
      next.selected = undefined
      if (capturedPiece) next.captured[playerId] = [...(next.captured[playerId] ?? []), capturedPiece]
      if (capturedPiece?.toLowerCase() === 'k') {
        next.status = 'finished'
        next.winnerId = playerId
        next.message = 'König geschlagen – Sieg!'
        return { state: next }
      }
      if (movingPiece === 'P' && Math.floor(index / 8) === 0) next.board[index] = 'Q'
      if (movingPiece === 'p' && Math.floor(index / 8) === 7) next.board[index] = 'q'
      next.turn += 1
      if (next.turn >= 80) {
        finishByMaterial(next)
        return { state: next }
      }
      const opponent = otherPlayerId(next.playerIds, playerId)
      if (allMoves(next, opponent).length === 0) {
        next.status = 'finished'
        next.winnerId = playerId
        next.message = 'Gegner hat keine Züge mehr!'
        return { state: next }
      }
      next.currentPlayerId = opponent
      next.message = ''
      return { state: next }
    },
    botMove(state, playerId) {
      if (state.status !== 'playing' || playerId !== state.currentPlayerId) return null
      const rng = createRng(state.seed + state.turn * 73 + 31)
      if (state.selected === undefined) {
        const color = state.playerIds.indexOf(playerId) === 0 ? 'w' : 'b'
        const pieces: number[] = []
        for (let index = 0; index < 64; index += 1) {
          const piece = state.board[index]
          if (piece && chessColor(piece) === color && chessMoves(state.board, index).length > 0) pieces.push(index)
        }
        if (pieces.length === 0) return null
        return { type: 'cell', id: String(pick(pieces, rng)) }
      }
      const targets = chessMoves(state.board, state.selected)
      if (targets.length === 0) return null
      const scored = targets.map((to) => {
        const target = state.board[to]
        const value = target ? { p: 1, n: 3, b: 3, r: 5, q: 9, k: 100 }[target.toLowerCase()] ?? 0 : 0
        return { to, score: value + rng() * 0.6 }
      })
      scored.sort((left, right) => right.score - left.score)
      return { type: 'cell', id: String(scored[0].to) }
    },
    getResult(state) {
      if (state.status !== 'finished') return null
      return { winnerId: state.winnerId, draw: state.draw, reason: state.message }
    },
  }
}

// ---------------------------------------------------------------------------
// Mühle (Nine Men's Morris)
// ---------------------------------------------------------------------------
interface MillsState extends GameStateBase {
  board: Array<number | null>
  phase: 'placing' | 'moving'
  mustRemove: boolean
  selected?: number
}

const MILL_POINTS: Array<[number, number]> = [
  [0, 0], [0, 3], [0, 6],
  [1, 1], [1, 3], [1, 5],
  [2, 2], [2, 3], [2, 4],
  [3, 0], [3, 1], [3, 2], [3, 4], [3, 5], [3, 6],
  [4, 2], [4, 3], [4, 4],
  [5, 1], [5, 3], [5, 5],
  [6, 0], [6, 3], [6, 6],
]
const MILL_LINES: number[][] = [
  [0, 1, 2], [3, 4, 5], [6, 7, 8], [9, 10, 11], [12, 13, 14],
  [15, 16, 17], [18, 19, 20], [21, 22, 23],
  [0, 9, 21], [3, 10, 18], [6, 11, 15], [1, 4, 7],
  [16, 19, 22], [8, 12, 17], [5, 13, 20], [2, 14, 23],
]
const MILL_COORDS = new Map(MILL_POINTS.map(([r, c], index) => [`${r}-${c}`, index]))
const MILL_CELL_IDS = new Map(MILL_POINTS.map(([r, c], index) => [index, `${r}-${c}`]))
const MILL_ADJ: number[][] = Array.from({ length: 24 }, () => [])
for (const line of MILL_LINES) {
  for (let i = 0; i < 2; i += 1) {
    const a = line[i]
    const b = line[i + 1]
    if (!MILL_ADJ[a].includes(b)) MILL_ADJ[a].push(b)
    if (!MILL_ADJ[b].includes(a)) MILL_ADJ[b].push(a)
  }
}
const inMill = (board: Array<number | null>, index: number, owner: number) =>
  MILL_LINES.some((line) => line.includes(index) && line.every((point) => board[point] === owner))

export function createMillsEngine(config: {
  id: string
  name: string
  description: string
  rules: string[]
}): GameEngine<MillsState> {
  const ownerIndex = (state: MillsState, playerId: string) => state.playerIds.indexOf(playerId)
  const canMove = (state: MillsState, playerId: string): boolean => {
    const owner = ownerIndex(state, playerId)
    if (state.phase === 'placing') return state.board.some((cell) => cell === null)
    return state.board.some((cell, index) => cell === owner && MILL_ADJ[index].some((to) => state.board[to] === null))
  }
  const finish = (state: MillsState) => {
    state.status = 'finished'
    state.message = 'Mühle gewonnen!'
  }
  return {
    id: config.id,
    name: config.name,
    category: 'board',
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
        board: Array.from({ length: 24 }, () => null),
        phase: 'placing',
        mustRemove: false,
      }
    },
    getView(state, viewerId) {
      const canAct = state.status === 'playing' && (viewerId === undefined || viewerId === state.currentPlayerId)
      const owner = ownerIndex(state, state.currentPlayerId)
      const opponent = 1 - owner
      const removable = new Set<number>()
      if (state.mustRemove) {
        const opponentAllInMill = state.board.every((cell, index) =>
          cell !== opponent || inMill(state.board, index, opponent),
        )
        state.board.forEach((cell, index) => {
          if (cell === opponent && (opponentAllInMill || !inMill(state.board, index, opponent))) {
            removable.add(index)
          }
        })
      }
      const targets = new Set<number>()
      if (canAct && !state.mustRemove && state.selected !== undefined) {
        for (const to of MILL_ADJ[state.selected]) {
          if (state.board[to] === null) targets.add(to)
        }
      }
      const cells: Array<{ id: string; label: string; disabled: boolean; selected?: boolean; highlight?: boolean; tone?: 'default' | 'accent' | 'warning' | 'muted' | 'success' | 'danger' }> = []
      for (let r = 0; r < 7; r += 1) {
        for (let c = 0; c < 7; c += 1) {
          const point = MILL_COORDS.get(`${r}-${c}`)
          if (point === undefined) {
            cells.push({ id: `x-${r}-${c}`, label: '', disabled: true, tone: 'muted' })
            continue
          }
          const value = state.board[point]
          const label = value === null ? '·' : value === 0 ? '🔵' : '🔴'
          let enabled = false
          if (canAct) {
            if (state.mustRemove) enabled = removable.has(point)
            else if (state.phase === 'placing') enabled = value === null
            else if (state.selected === undefined) enabled = value === owner && MILL_ADJ[point].some((to) => state.board[to] === null)
            else enabled = targets.has(point)
          }
          cells.push({
            id: `${r}-${c}`,
            label,
            disabled: !enabled,
            selected: state.selected === point,
            highlight: targets.has(point) || (state.mustRemove && enabled),
            tone: value === 0 ? ('accent' as const) : value === 1 ? ('warning' as const) : ('muted' as const),
          })
        }
      }
      return {
        kind: 'grid',
        columns: 7,
        cells,
        aspect: 'square',
        prompt:
          state.message ||
          (state.mustRemove
            ? 'Mühle gebildet! Wähle eine gegnerische Figur zum Entfernen.'
            : state.phase === 'placing'
              ? 'Setze eine Figur. Drei in einer Linie bilden eine Mühle.'
              : state.selected === undefined
                ? 'Wähle eine Figur und ziehe sie auf ein direkt verbundenes Nachbarfeld.'
                : 'Wähle ein Nachbarfeld.'),
        status: state.status === 'finished' ? 'Mühle beendet!' : `Phase: ${state.phase === 'placing' ? 'Setzen' : 'Ziehen'}`,
        stats: [
          { label: 'Spieler 1', value: `${state.board.filter((cell) => cell === 0).length} Figuren` },
          { label: 'Spieler 2', value: `${state.board.filter((cell) => cell === 1).length} Figuren` },
        ],
      }
    },
    applyAction(state, playerId, action) {
      if (state.status !== 'playing') return { state, error: 'Das Spiel ist bereits beendet.' }
      if (playerId !== state.currentPlayerId) return { state, error: 'Du bist nicht am Zug.' }
      if (action.type !== 'cell' || typeof action.id !== 'string') return { state, error: 'Ungültiges Feld.' }
      const point = MILL_COORDS.get(action.id)
      if (point === undefined) return { state, error: 'Kein gültiger Spielpunkt.' }
      const owner = ownerIndex(state, playerId)
      const opponent = 1 - owner
      const next = cloneState(state)
      if (next.mustRemove) {
        if (next.board[point] !== opponent) return { state, error: 'Wähle eine gegnerische Figur.' }
        const allInMill = next.board.every((cell, index) => cell !== opponent || inMill(next.board, index, opponent))
        if (!allInMill && inMill(next.board, point, opponent)) {
          return { state, error: 'Figuren in einer Mühle dürfen nicht entfernt werden.' }
        }
        next.board[point] = null
        next.mustRemove = false
        next.turn += 1
        if (next.board.every((cell) => cell !== null)) next.phase = 'moving'
        const opponentPieces = next.board.filter((cell) => cell === opponent).length
        const other = otherPlayerId(next.playerIds, playerId)
        next.currentPlayerId = other
        if (opponentPieces < 3 || !canMove(next, other)) {
          finish(next)
          next.winnerId = playerId
        } else {
          next.message = ''
        }
        return { state: next }
      }
      if (next.phase === 'placing') {
        if (next.board[point] !== null) return { state, error: 'Dieses Feld ist bereits belegt.' }
        next.board[point] = owner
        next.selected = undefined
        const formed = inMill(next.board, point, owner)
        const opponentPieces = next.board.filter((cell) => cell === opponent).length
        if (formed && opponentPieces > 0) {
          next.mustRemove = true
          next.message = 'Mühle! Entferne eine gegnerische Figur.'
          return { state: next }
        }
        next.turn += 1
        if (next.board.every((cell) => cell !== null)) next.phase = 'moving'
        const other = otherPlayerId(next.playerIds, playerId)
        next.currentPlayerId = other
        if (!canMove(next, other)) {
          finish(next)
          next.winnerId = playerId
        }
        return { state: next }
      }
      if (next.selected === undefined) {
        if (next.board[point] !== owner) return { state, error: 'Wähle eine eigene Figur.' }
        if (!MILL_ADJ[point].some((to) => next.board[to] === null)) {
          return { state, error: 'Diese Figur ist blockiert.' }
        }
        next.selected = point
        next.message = ''
        return { state: next }
      }
      if (point === next.selected) {
        next.selected = undefined
        next.message = ''
        return { state: next }
      }
      if (!MILL_ADJ[next.selected].includes(point) || next.board[point] !== null) {
        return { state, error: 'Zug auf ein direkt verbundenes freies Nachbarfeld nötig.' }
      }
      next.board[point] = owner
      next.board[next.selected] = null
      next.selected = undefined
      const formed = inMill(next.board, point, owner)
      if (formed && next.board.some((cell) => cell === opponent)) {
        next.mustRemove = true
        next.message = 'Mühle! Entferne eine gegnerische Figur.'
        return { state: next }
      }
      next.turn += 1
      const other = otherPlayerId(next.playerIds, playerId)
      next.currentPlayerId = other
      if (!canMove(next, other)) {
        finish(next)
        next.winnerId = playerId
      }
      return { state: next }
    },
    botMove(state, playerId) {
      if (state.status !== 'playing' || playerId !== state.currentPlayerId) return null
      const owner = ownerIndex(state, playerId)
      const opponent = 1 - owner
      const rng = createRng(state.seed + state.turn * 47 + 13)
      const idFor = (point: number) => MILL_CELL_IDS.get(point) as string
      if (state.mustRemove) {
        const allInMill = state.board.every((cell, index) => cell !== opponent || inMill(state.board, index, opponent))
        const targets: number[] = []
        state.board.forEach((cell, index) => {
          if (cell === opponent && (allInMill || !inMill(state.board, index, opponent))) targets.push(index)
        })
        if (targets.length === 0) return null
        return { type: 'cell', id: idFor(pick(targets, rng)) }
      }
      if (state.phase === 'placing') {
        const empties: number[] = []
        state.board.forEach((cell, index) => {
          if (cell === null) empties.push(index)
        })
        if (empties.length === 0) return null
        const millMoves = empties.filter((point) => {
          const probe = [...state.board]
          probe[point] = owner
          return inMill(probe, point, owner)
        })
        return { type: 'cell', id: idFor(pick(millMoves.length > 0 ? millMoves : empties, rng)) }
      }
      if (state.selected === undefined) {
        const movable: number[] = []
        state.board.forEach((cell, index) => {
          if (cell === owner && MILL_ADJ[index].some((to) => state.board[to] === null)) movable.push(index)
        })
        if (movable.length === 0) return null
        return { type: 'cell', id: idFor(pick(movable, rng)) }
      }
      const targets = MILL_ADJ[state.selected].filter((to) => state.board[to] === null)
      if (targets.length === 0) return null
      const millTargets = targets.filter((to) => {
        const probe = [...state.board]
        probe[to] = owner
        probe[state.selected as number] = null
        return inMill(probe, to, owner)
      })
      return { type: 'cell', id: idFor(pick(millTargets.length > 0 ? millTargets : targets, rng)) }
    },
    getResult(state) {
      if (state.status !== 'finished') return null
      return { winnerId: state.winnerId, draw: state.draw, reason: state.message }
    },
  }
}

// ---------------------------------------------------------------------------
// Go 9x9
// ---------------------------------------------------------------------------
interface GoState extends GameStateBase {
  board: number[]
  passes: number
  captures: Record<string, number>
  previousBoard?: number[]
  lastMove?: number
}

const GO_DIRS4 = [[-1, 0], [1, 0], [0, -1], [0, 1]]

function goGroup(board: number[], start: number, size = 9): { stones: number[]; liberties: number } {
  const color = board[start]
  const stack = [start]
  const seen = new Set<number>([start])
  const liberties = new Set<number>()
  while (stack.length > 0) {
    const current = stack.pop() as number
    const r = Math.floor(current / size)
    const c = current % size
    for (const [dr, dc] of GO_DIRS4) {
      const nr = r + dr
      const nc = c + dc
      if (nr < 0 || nr >= size || nc < 0 || nc >= size) continue
      const next = nr * size + nc
      if (board[next] === 0) liberties.add(next)
      else if (board[next] === color && !seen.has(next)) {
        seen.add(next)
        stack.push(next)
      }
    }
  }
  return { stones: [...seen], liberties: liberties.size }
}

export function createGoEngine(config: {
  id: string
  name: string
  description: string
  rules: string[]
}): GameEngine<GoState> {
  const size = 9
  const total = 81
  const colorFor = (state: GoState, playerId: string) => (state.playerIds.indexOf(playerId) === 0 ? 1 : 2)
  const score = (state: GoState) => {
    const scores: Record<number, number> = { 1: 0, 2: 0 }
    for (let index = 0; index < total; index += 1) {
      const value = state.board[index]
      if (value === 1 || value === 2) scores[value] = (scores[value] ?? 0) + 1
    }
    const seen = new Set<number>()
    for (let index = 0; index < total; index += 1) {
      if (state.board[index] !== 0 || seen.has(index)) continue
      const stack = [index]
      const region: number[] = []
      const borders = new Set<number>()
      seen.add(index)
      while (stack.length > 0) {
        const current = stack.pop() as number
        region.push(current)
        const r = Math.floor(current / size)
        const c = current % size
        for (const [dr, dc] of GO_DIRS4) {
          const nr = r + dr
          const nc = c + dc
          if (nr < 0 || nr >= size || nc < 0 || nc >= size) continue
          const next = nr * size + nc
          if (state.board[next] === 0) {
            if (!seen.has(next)) {
              seen.add(next)
              stack.push(next)
            }
          } else borders.add(state.board[next])
        }
      }
      if (borders.size === 1) {
        const color = [...borders][0] as 1 | 2
        scores[color] += region.length
      }
    }
    return scores
  }
  const finish = (state: GoState) => {
    state.status = 'finished'
    const scores = score(state)
    const [a, b] = state.playerIds
    if (scores[1] === scores[2]) state.draw = true
    else state.winnerId = scores[1] > scores[2] ? a : b
    state.message = `Punkte: ${scores[1]} : ${scores[2]}`
  }
  const tryPlace = (state: GoState, playerId: string, index: number): { state?: GoState; error?: string } => {
    if (state.board[index] !== 0) return { error: 'Dieser Punkt ist besetzt.' }
    const color = colorFor(state, playerId)
    const probe = [...state.board]
    probe[index] = color
    const opponentColor = 3 - color
    let captured = 0
    for (const [dr, dc] of GO_DIRS4) {
      const r = Math.floor(index / size) + dr
      const c = (index % size) + dc
      if (r < 0 || r >= size || c < 0 || c >= size) continue
      const neighbor = r * size + c
      if (probe[neighbor] !== opponentColor) continue
      const group = goGroup(probe, neighbor)
      if (group.liberties === 0) {
        for (const stone of group.stones) probe[stone] = 0
        captured += group.stones.length
      }
    }
    const ownGroup = goGroup(probe, index)
    if (ownGroup.liberties === 0) return { error: 'Selbstmord ist nicht erlaubt.' }
    if (state.previousBoard && probe.every((value, i) => value === state.previousBoard?.[i])) {
      return { error: 'Ko: Der vorherige Brettzustand darf nicht wiederholt werden.' }
    }
    const next = cloneState(state)
    next.previousBoard = [...state.board]
    next.board = probe
    next.lastMove = index
    next.passes = 0
    next.turn += 1
    next.captures[playerId] = (next.captures[playerId] ?? 0) + captured
    next.message = captured > 0 ? `${captured} Stein(e) gefangen!` : ''
    if (!next.board.some((value) => value === 0) || next.turn >= 140) {
      finish(next)
    } else {
      next.currentPlayerId = otherPlayerId(next.playerIds, playerId)
    }
    return { state: next }
  }
  return {
    id: config.id,
    name: config.name,
    category: 'board',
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
        board: Array.from({ length: total }, () => 0),
        passes: 0,
        captures: { [players[0]]: 0, [players[1]]: 0 },
      }
    },
    getView(state, viewerId) {
      const canAct = state.status === 'playing' && (viewerId === undefined || viewerId === state.currentPlayerId)
      const cells = state.board.map((value, index) => ({
        id: String(index),
        label: value === 1 ? '⚫' : value === 2 ? '⚪' : '·',
        disabled: state.status !== 'playing' || !canAct || value !== 0,
        highlight: state.lastMove === index,
        tone: value === 1 ? ('accent' as const) : value === 2 ? ('warning' as const) : ('muted' as const),
      }))
      const [a, b] = state.playerIds
      return {
        kind: 'grid',
        columns: size,
        cells,
        aspect: 'square',
        prompt: state.message || 'Setze einen Stein oder passe. Zwei Pässe beenden die Partie.',
        options: [
          {
            id: 'pass',
            label: 'Passen',
            disabled: !canAct || state.status !== 'playing',
            action: { type: 'pass' },
            tone: 'default' as const,
          },
        ],
        status: state.status === 'finished' ? (state.draw ? 'Unentschieden!' : 'Go-Partie beendet!') : `Gefangen: ${state.captures[a] ?? 0} : ${state.captures[b] ?? 0}`,
        stats: [
          { label: 'Spieler 1 ⚫', value: `${state.board.filter((v) => v === 1).length} Steine` },
          { label: 'Spieler 2 ⚪', value: `${state.board.filter((v) => v === 2).length} Steine` },
        ],
      }
    },
    applyAction(state, playerId, action) {
      if (state.status !== 'playing') return { state, error: 'Das Spiel ist bereits beendet.' }
      if (playerId !== state.currentPlayerId) return { state, error: 'Du bist nicht am Zug.' }
      if (action.type === 'pass') {
        const next = cloneState(state)
        next.passes += 1
        next.turn += 1
        next.message = 'Gepasst.'
        if (next.passes >= 2 || next.turn >= 140) {
          finish(next)
        } else {
          next.currentPlayerId = otherPlayerId(next.playerIds, playerId)
        }
        return { state: next }
      }
      if (action.type !== 'cell' || typeof action.id !== 'string') return { state, error: 'Ungültiger Zug.' }
      const index = Number(action.id)
      if (!Number.isInteger(index) || index < 0 || index >= total) return { state, error: 'Punkt existiert nicht.' }
      const result = tryPlace(state, playerId, index)
      if (result.error || !result.state) return { state, error: result.error ?? 'Ungültiger Zug.' }
      return { state: result.state }
    },
    botMove(state, playerId) {
      if (state.status !== 'playing' || playerId !== state.currentPlayerId) return null
      const rng = createRng(state.seed + state.turn * 61 + 9)
      const candidates = shuffle(
        Array.from({ length: total }, (_, index) => index).filter((index) => state.board[index] === 0),
        rng,
      )
      // Prefer points near existing stones.
      const preferred = candidates.filter((index) => {
        const r = Math.floor(index / size)
        const c = index % size
        return GO_DIRS4.some(([dr, dc]) => {
          const nr = r + dr
          const nc = c + dc
          return nr >= 0 && nr < size && nc >= 0 && nc < size && state.board[nr * size + nc] !== 0
        })
      })
      const pool = (preferred.length > 0 ? preferred : candidates).slice(0, 14)
      for (const index of pool) {
        if (!tryPlace(state, playerId, index).error) return { type: 'cell', id: String(index) }
      }
      return { type: 'pass' }
    },
    getResult(state) {
      if (state.status !== 'finished') return null
      return { winnerId: state.winnerId, draw: state.draw, reason: state.message }
    },
  }
}

// ---------------------------------------------------------------------------
// Backgammon Race (compact race variant)
// ---------------------------------------------------------------------------
interface BackgammonState extends GameStateBase {
  positions: Record<string, number>
  dice: number[]
  movesLeft: number
}

export function createBackgammonEngine(config: {
  id: string
  name: string
  description: string
  rules: string[]
}): GameEngine<BackgammonState> {
  const goal = 24
  const rollDice = (seed: number, turn: number) => {
    const rng = createRng(seed + turn * 101 + 3)
    return [randomInt(rng, 1, 6), randomInt(rng, 1, 6)]
  }
  return {
    id: config.id,
    name: config.name,
    category: 'board',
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
        positions: { [players[0]]: 0, [players[1]]: 0 },
        dice: rollDice(seed, 0),
        movesLeft: 0,
      }
    },
    getView(state) {
      const [a, b] = state.playerIds
      const p = state.positions[state.currentPlayerId] ?? 0
      const options: Array<{ id: string; label: string; disabled?: boolean; action?: GameAction }> = []
      const seen = new Set<number>()
      for (const die of state.dice) {
        if (seen.has(die)) continue
        seen.add(die)
        const target = p + die
        const label = target > goal ? `Würfel ${die}: Überspringen (Ziel ${goal})` : `Würfel ${die}: ${p} → ${target}`
        options.push({
          id: `die-${die}`,
          label,
          disabled: state.status !== 'playing',
          action: { type: 'move', steps: die },
        })
      }
      return {
        kind: 'choice',
        prompt:
          state.message ||
          `Würfel: ${state.dice.join(' + ')} · Deine Position: ${p}/${goal}. Wähle einen Zug.`,
        hint: 'Race-Variante: Kein Schlagen – wer zuerst exakt Feld 24 erreicht, gewinnt.',
        options,
        status: state.status === 'finished' ? 'Backgammon-Rennen beendet!' : 'Bringe deinen Läufer zuerst ins Ziel.',
        stats: [
          { label: 'Spieler 1', value: `Feld ${state.positions[a] ?? 0}/${goal}` },
          { label: 'Spieler 2', value: `Feld ${state.positions[b] ?? 0}/${goal}` },
          { label: 'Würfel', value: state.dice.join(' · ') },
        ],
      }
    },
    applyAction(state, playerId, action) {
      if (state.status !== 'playing') return { state, error: 'Das Spiel ist bereits beendet.' }
      if (playerId !== state.currentPlayerId) return { state, error: 'Du bist nicht am Zug.' }
      if (action.type !== 'move' || typeof action.steps !== 'number') return { state, error: 'Ungültiger Zug.' }
      if (!state.dice.includes(action.steps)) return { state, error: 'Dieser Würfelwert steht nicht zur Verfügung.' }
      const pos = state.positions[playerId] ?? 0
      const target = pos + action.steps
      const overshoot = target > goal
      const next = cloneState(state)
      next.turn += 1
      if (!overshoot) {
        next.positions[playerId] = target
        if (target === goal) {
          next.status = 'finished'
          next.winnerId = playerId
          next.message = 'Ziel erreicht – gewonnen!'
          return { state: next }
        }
        next.message = `Auf Feld ${target} gezogen.`
      } else {
        next.message = `Wurf ${action.steps} überspringt das Ziel – Zug ausgelassen.`
      }
      next.currentPlayerId = otherPlayerId(next.playerIds, playerId)
      next.dice = rollDice(next.seed, next.turn)
      next.movesLeft = 0
      return { state: next }
    },
    botMove(state, playerId) {
      if (state.status !== 'playing' || playerId !== state.currentPlayerId) return null
      const pos = state.positions[playerId] ?? 0
      const rng = createRng(state.seed + state.turn * 83 + 11)
      const seen = new Set<number>()
      const accurate = rng() < 0.78
      let candidates = state.dice.filter((die) => {
        if (seen.has(die)) return false
        seen.add(die)
        return pos + die <= goal
      })
      if (candidates.length === 0) {
        const die = state.dice[0] ?? 1
        return { type: 'move', steps: die }
      }
      if (accurate) candidates = [...candidates].sort((left, right) => right - left)
      const steps = accurate ? candidates[0] : candidates[randomInt(rng, 0, candidates.length - 1)]
      return { type: 'move', steps }
    },
    getResult(state) {
      if (state.status !== 'finished') return null
      return { winnerId: state.winnerId, draw: state.draw, reason: state.message }
    },
  }
}

export type { GameAction, GameEngine, GameStateBase }
export { coord, parseCoord, nextPlayerId }
