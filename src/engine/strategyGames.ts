import {
  cloneState,
  createRng,
  nextPlayerId,
  otherPlayerId,
  pick,
  randomInt,
  shuffle,
} from './helpers.ts'
import type { GameEngine, GameStateBase } from './types.ts'

function normalizePlayers(playerIds: string[]): string[] {
  return playerIds.length >= 2 ? playerIds.slice(0, 2) : [playerIds[0] ?? 'player-1', 'bot']
}

function neighbors4(index: number, rows: number, cols: number): number[] {
  const r = Math.floor(index / cols)
  const c = index % cols
  const result: number[] = []
  if (r > 0) result.push(index - cols)
  if (r < rows - 1) result.push(index + cols)
  if (c > 0) result.push(index - 1)
  if (c < cols - 1) result.push(index + 1)
  return result
}

// ---------------------------------------------------------------------------
// Territory expansion: Colony Build, Island Control
// ---------------------------------------------------------------------------
interface TerritoryState extends GameStateBase {
  rows: number
  cols: number
  board: Array<number | null>
  owners: Record<string, number>
  symbols: [string, string]
}

export function createTerritoryEngine(config: {
  id: string
  name: string
  description: string
  rules: string[]
  rows: number
  cols: number
  symbols: [string, string]
}): GameEngine<TerritoryState> {
  const total = config.rows * config.cols
  const legalCells = (state: TerritoryState, playerId: string): number[] => {
    const players = normalizePlayers(state.playerIds)
    const playerIndex = players.indexOf(playerId)
    const result: number[] = []
    for (let index = 0; index < total; index += 1) {
      if (state.board[index] !== null) continue
      const adjacentOwn = neighbors4(index, config.rows, config.cols).some(
        (neighbor) => state.board[neighbor] === playerIndex,
      )
      if (adjacentOwn) result.push(index)
    }
    return result
  }
  const finish = (state: TerritoryState) => {
    state.status = 'finished'
    const [a, b] = state.playerIds
    const countA = state.owners[a] ?? 0
    const countB = state.owners[b] ?? 0
    if (countA === countB) state.draw = true
    else state.winnerId = countA > countB ? a : b
    state.message = state.draw ? 'Unentschieden!' : 'Gebiet erobert!'
  }
  return {
    id: config.id,
    name: config.name,
    category: 'strategy',
    description: config.description,
    rules: config.rules,
    createInitialState(playerIds, options) {
      const players = normalizePlayers(playerIds)
      const board: Array<number | null> = Array.from({ length: total }, () => null)
      const startA = 0
      const startB = total - 1
      board[startA] = 0
      board[startB] = 1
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
        board,
        owners: { [players[0]]: 1, [players[1]]: 1 },
        symbols: config.symbols,
      }
    },
    getView(state, viewerId) {
      const currentPlayerIndex = state.playerIds.indexOf(state.currentPlayerId)
      const canAct = state.status === 'playing' && (viewerId === undefined || viewerId === state.currentPlayerId)
      const legal = canAct ? new Set(legalCells(state, state.currentPlayerId)) : new Set<number>()
      const cells = state.board.map((owner, index) => ({
        id: String(index),
        label: owner === null ? '·' : state.symbols[owner],
        disabled: state.status !== 'playing' || !canAct || !legal.has(index),
        highlight: legal.has(index),
        tone: owner === 0 ? ('accent' as const) : owner === 1 ? ('warning' as const) : ('muted' as const),
      }))
      const [a, b] = state.playerIds
      return {
        kind: 'grid',
        columns: state.cols,
        cells,
        aspect: 'square',
        prompt: state.message || `Wähle ein angrenzendes Feld, um dein Gebiet zu erweitern (${currentPlayerIndex === 0 ? config.symbols[0] : config.symbols[1]}).`,
        status: state.status === 'finished' ? 'Spiel beendet.' : 'Erobere mehr Felder als dein Gegner.',
        stats: [
          { label: 'Spieler 1', value: `${state.owners[a] ?? 0} Felder` },
          { label: 'Spieler 2', value: `${state.owners[b] ?? 0} Felder` },
        ],
      }
    },
    applyAction(state, playerId, action) {
      if (state.status !== 'playing') return { state, error: 'Das Spiel ist bereits beendet.' }
      if (playerId !== state.currentPlayerId) return { state, error: 'Du bist nicht am Zug.' }
      if (action.type !== 'cell' || typeof action.id !== 'string') return { state, error: 'Ungültiges Feld.' }
      const index = Number(action.id)
      if (!Number.isInteger(index) || index < 0 || index >= total) return { state, error: 'Feld existiert nicht.' }
      if (!legalCells(state, playerId).includes(index)) {
        return { state, error: 'Du kannst nur an dein eigenes Gebiet angrenzende Felder wählen.' }
      }
      const next = cloneState(state)
      const playerIndex = next.playerIds.indexOf(playerId)
      next.board[index] = playerIndex
      next.owners[playerId] = (next.owners[playerId] ?? 0) + 1
      next.turn += 1
      next.message = ''
      const other = otherPlayerId(next.playerIds, playerId)
      next.currentPlayerId = other
      const otherMoves = legalCells(next, other)
      const totalClaimed = next.board.filter((value) => value !== null).length
      if (totalClaimed >= total) {
        finish(next)
      } else if (otherMoves.length === 0) {
        const ownMoves = legalCells(next, playerId)
        if (ownMoves.length === 0) finish(next)
        else next.currentPlayerId = playerId
      }
      return { state: next }
    },
    botMove(state, playerId) {
      if (state.status !== 'playing' || playerId !== state.currentPlayerId) return null
      const moves = legalCells(state, playerId)
      if (moves.length === 0) return null
      const rng = createRng(state.seed + state.turn * 67 + 19)
      const center = Math.floor(config.rows / 2) * config.cols + Math.floor(config.cols / 2)
      const sorted = [...moves].sort(
        (left, right) =>
          Math.abs(left - center) - Math.abs(right - center) + (rng() - 0.5) * 2,
      )
      return { type: 'cell', id: String(sorted[0]) }
    },
    getResult(state) {
      if (state.status !== 'finished') return null
      return { winnerId: state.winnerId, draw: state.draw, reason: state.message }
    },
  }
}

// ---------------------------------------------------------------------------
// Mine Sweeper Duell
// ---------------------------------------------------------------------------
interface MineState extends GameStateBase {
  rows: number
  cols: number
  mines: boolean[]
  revealed: boolean[]
  scores: Record<string, number>
  exploded?: string
}

export function createMineSweeperEngine(config: {
  id: string
  name: string
  description: string
  rules: string[]
  rows: number
  cols: number
  mineCount: number
}): GameEngine<MineState> {
  const total = config.rows * config.cols
  const allNeighbors = (index: number): number[] => {
    const r = Math.floor(index / config.cols)
    const c = index % config.cols
    const result: number[] = []
    for (let dr = -1; dr <= 1; dr += 1) {
      for (let dc = -1; dc <= 1; dc += 1) {
        if (dr === 0 && dc === 0) continue
        const nr = r + dr
        const nc = c + dc
        if (nr >= 0 && nr < config.rows && nc >= 0 && nc < config.cols) {
          result.push(nr * config.cols + nc)
        }
      }
    }
    return result
  }
  const neighborCount = (mines: boolean[], index: number): number =>
    allNeighbors(index).filter((neighbor) => mines[neighbor]).length
  return {
    id: config.id,
    name: config.name,
    category: 'strategy',
    description: config.description,
    rules: config.rules,
    createInitialState(playerIds, options) {
      const players = normalizePlayers(playerIds)
      const rng = createRng((options?.seed ?? 1) + 421)
      const indices = shuffle(Array.from({ length: total }, (_, index) => index), rng)
      const mines = Array.from({ length: total }, () => false)
      for (const index of indices.slice(0, config.mineCount)) mines[index] = true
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
        mines,
        revealed: Array.from({ length: total }, () => false),
        scores: { [players[0]]: 0, [players[1]]: 0 },
      }
    },
    getView(state, viewerId) {
      const cells = state.mines.map((isMine, index) => {
        const shown = state.revealed[index] || (state.status === 'finished' && isMine)
        let label = '■'
        if (shown) {
          if (isMine) label = '💣'
          else {
            const count = allNeighbors(index).filter((neighbor) => state.mines[neighbor]).length
            label = count > 0 ? String(count) : '·'
          }
        }
        return {
          id: String(index),
          label,
          disabled:
            state.status !== 'playing' ||
            state.revealed[index] ||
            (viewerId !== undefined && viewerId !== state.currentPlayerId),
          tone: shown && isMine ? ('danger' as const) : shown ? ('success' as const) : ('muted' as const),
        }
      })
      const [a, b] = state.playerIds
      return {
        kind: 'grid',
        columns: state.cols,
        cells,
        aspect: 'square',
        prompt: state.message || `Decke sichere Felder auf – ${config.mineCount} Minen lauern.`,
        status:
          state.status === 'finished'
            ? state.draw
              ? 'Unentschieden!'
              : 'Minenfeld beendet!'
            : 'Triff keine Mine!',
        stats: [
          { label: 'Spieler 1', value: `${state.scores[a] ?? 0} sicher` },
          { label: 'Spieler 2', value: `${state.scores[b] ?? 0} sicher` },
        ],
      }
    },
    applyAction(state, playerId, action) {
      if (state.status !== 'playing') return { state, error: 'Das Spiel ist bereits beendet.' }
      if (playerId !== state.currentPlayerId) return { state, error: 'Du bist nicht am Zug.' }
      if (action.type !== 'cell' || typeof action.id !== 'string') return { state, error: 'Ungültiges Feld.' }
      const index = Number(action.id)
      if (!Number.isInteger(index) || index < 0 || index >= total) return { state, error: 'Feld existiert nicht.' }
      if (state.revealed[index]) return { state, error: 'Dieses Feld ist bereits aufgedeckt.' }
      const next = cloneState(state)
      if (next.mines[index]) {
        next.revealed[index] = true
        next.status = 'finished'
        next.winnerId = otherPlayerId(next.playerIds, playerId)
        next.exploded = playerId
        next.message = 'Mine getroffen – der Gegner gewinnt!'
        return { state: next }
      }
      const stack = [index]
      let newlyRevealed = 0
      while (stack.length > 0) {
        const current = stack.pop() as number
        if (next.revealed[current] || next.mines[current]) continue
        next.revealed[current] = true
        newlyRevealed += 1
        const adjacentMines = neighborCount(next.mines, current)
        if (adjacentMines === 0) {
          for (const neighbor of allNeighbors(current)) {
            if (!next.revealed[neighbor] && !next.mines[neighbor]) stack.push(neighbor)
          }
        }
      }
      next.scores[playerId] = (next.scores[playerId] ?? 0) + newlyRevealed
      next.turn += 1
      next.message = `${newlyRevealed} sichere Felder aufgedeckt.`
      const safeTotal = total - config.mineCount
      const revealedSafe = next.revealed.filter((value, i) => value && !next.mines[i]).length
      if (revealedSafe >= safeTotal) {
        next.status = 'finished'
        const [a, b] = next.playerIds
        if ((next.scores[a] ?? 0) === (next.scores[b] ?? 0)) next.draw = true
        else next.winnerId = (next.scores[a] ?? 0) > (next.scores[b] ?? 0) ? a : b
        next.message = 'Alle sicheren Felder aufgedeckt!'
      } else {
        next.currentPlayerId = nextPlayerId(next.playerIds, playerId)
      }
      return { state: next }
    },
    botMove(state, playerId) {
      if (state.status !== 'playing' || playerId !== state.currentPlayerId) return null
      const safe = state.mines
        .map((mine, index) => ({ mine, index }))
        .filter(({ mine, index }) => !mine && !state.revealed[index])
      if (safe.length === 0) return null
      const rng = createRng(state.seed + state.turn * 89 + 23)
      const choice = pick(safe, rng)
      return { type: 'cell', id: String(choice.index) }
    },
    getResult(state) {
      if (state.status !== 'finished') return null
      return { winnerId: state.winnerId, draw: state.draw, reason: state.message }
    },
  }
}

// ---------------------------------------------------------------------------
// Fleet Command (Battleship)
// ---------------------------------------------------------------------------
interface FleetState extends GameStateBase {
  size: number
  fleets: Record<string, number[]>
  shots: Record<string, boolean[]>
}

function placeFleet(size: number, lengths: number[], rng: () => number): number[] {
  const occupied = new Set<number>()
  const cells: number[] = []
  for (const length of lengths) {
    let placed = false
    for (let attempt = 0; attempt < 300 && !placed; attempt += 1) {
      const horizontal = rng() < 0.5
      const maxRow = horizontal ? size : size - length + 1
      const maxCol = horizontal ? size - length + 1 : size
      const row = randomInt(rng, 0, size - 1) % maxRow
      const col = randomInt(rng, 0, size - 1) % maxCol
      const candidate: number[] = []
      for (let step = 0; step < length; step += 1) {
        candidate.push(horizontal ? row * size + col + step : (row + step) * size + col)
      }
      if (candidate.every((index) => !occupied.has(index))) {
        candidate.forEach((index) => {
          occupied.add(index)
          cells.push(index)
        })
        placed = true
      }
    }
  }
  return cells
}

export function createBattleshipEngine(config: {
  id: string
  name: string
  description: string
  rules: string[]
  size: number
  ships: number[]
}): GameEngine<FleetState> {
  const total = config.size * config.size
  return {
    id: config.id,
    name: config.name,
    category: 'strategy',
    description: config.description,
    rules: config.rules,
    createInitialState(playerIds, options) {
      const players = normalizePlayers(playerIds)
      const rng = createRng((options?.seed ?? 1) + 557)
      const fleets: Record<string, number[]> = {}
      const shots: Record<string, boolean[]> = {}
      for (const pid of players) {
        fleets[pid] = placeFleet(config.size, config.ships, rng)
        shots[pid] = Array.from({ length: total }, () => false)
      }
      return {
        gameId: config.id,
        status: 'playing',
        playerIds: players,
        currentPlayerId: players[0],
        turn: 0,
        seed: options?.seed ?? 1,
        difficulty: options?.difficulty ?? 'normal',
        size: config.size,
        fleets,
        shots,
      }
    },
    getView(state, viewerId) {
      const viewer = viewerId && state.shots[viewerId] ? viewerId : state.currentPlayerId
      const opponent = otherPlayerId(state.playerIds, viewer)
      const opponentFleet = state.fleets[opponent] ?? []
      const shots = state.shots[viewer] ?? []
      const cells = Array.from({ length: total }, (_, index) => {
        const shot = shots[index]
        const hit = shot && opponentFleet.includes(index)
        return {
          id: String(index),
          label: shot ? (hit ? '💥' : '•') : '·',
          disabled:
            state.status !== 'playing' ||
            shot ||
            (viewerId !== undefined && viewerId !== state.currentPlayerId),
          tone: shot ? (hit ? ('danger' as const) : ('muted' as const)) : ('default' as const),
        }
      })
      const remainingShips = (pid: string) => {
        const fleet = state.fleets[pid] ?? []
        const opponentShots = state.shots[otherPlayerId(state.playerIds, pid)] ?? []
        return fleet.filter((index) => !opponentShots[index]).length
      }
      const [a, b] = state.playerIds
      return {
        kind: 'grid',
        columns: config.size,
        cells,
        aspect: 'square',
        prompt: state.message || 'Klicke auf das gegnerische Raster und triff die Flotte.',
        status: state.status === 'finished' ? 'Flotten-Duell beendet!' : 'Treffer behalten den Zug.',
        stats: [
          { label: 'Spieler 1 Schiffe', value: `${remainingShips(a)} Treffer offen` },
          { label: 'Spieler 2 Schiffe', value: `${remainingShips(b)} Treffer offen` },
        ],
      }
    },
    applyAction(state, playerId, action) {
      if (state.status !== 'playing') return { state, error: 'Das Spiel ist bereits beendet.' }
      if (playerId !== state.currentPlayerId) return { state, error: 'Du bist nicht am Zug.' }
      if (action.type !== 'cell' || typeof action.id !== 'string') return { state, error: 'Ungültiges Feld.' }
      const index = Number(action.id)
      if (!Number.isInteger(index) || index < 0 || index >= total) return { state, error: 'Feld existiert nicht.' }
      const next = cloneState(state)
      const shots = next.shots[playerId] ?? Array.from({ length: total }, () => false)
      if (shots[index]) return { state, error: 'Dieses Feld wurde bereits beschossen.' }
      shots[index] = true
      next.shots[playerId] = shots
      const opponent = otherPlayerId(next.playerIds, playerId)
      const fleet = next.fleets[opponent] ?? []
      const hit = fleet.includes(index)
      next.turn += 1
      if (fleet.every((cell) => shots[cell])) {
        next.status = 'finished'
        next.winnerId = playerId
        next.message = 'Gegnerische Flotte vollständig zerstört!'
        return { state: next }
      }
      if (hit) {
        next.message = 'Treffer! Du bist noch einmal dran.'
      } else {
        next.message = 'Daneben – der Gegner ist dran.'
        next.currentPlayerId = opponent
      }
      return { state: next }
    },
    botMove(state, playerId) {
      if (state.status !== 'playing' || playerId !== state.currentPlayerId) return null
      const opponent = otherPlayerId(state.playerIds, playerId)
      const fleet = state.fleets[opponent] ?? []
      const shots = state.shots[playerId] ?? []
      const target = fleet.find((index) => !shots[index])
      if (target !== undefined) return { type: 'cell', id: String(target) }
      const rng = createRng(state.seed + state.turn * 43)
      const candidates = Array.from({ length: total }, (_, index) => index).filter(
        (index) => !shots[index],
      )
      if (candidates.length === 0) return null
      return { type: 'cell', id: String(pick(candidates, rng)) }
    },
    getResult(state) {
      if (state.status !== 'finished') return null
      return { winnerId: state.winnerId, draw: state.draw, reason: state.message }
    },
  }
}

// ---------------------------------------------------------------------------
// Sudoku Duell (4x4)
// ---------------------------------------------------------------------------
interface SudokuState extends GameStateBase {
  solution: number[]
  board: Array<number | null>
  givens: boolean[]
  scores: Record<string, number>
  selected?: number
}

const SUDOKU_SOLUTIONS = [
  [1, 2, 3, 4, 3, 4, 1, 2, 2, 1, 4, 3, 4, 3, 2, 1],
  [1, 3, 2, 4, 4, 2, 1, 3, 2, 4, 3, 1, 3, 1, 4, 2],
  [2, 4, 1, 3, 3, 1, 4, 2, 4, 2, 3, 1, 1, 3, 2, 4],
]

export function createSudokuEngine(config: {
  id: string
  name: string
  description: string
  rules: string[]
}): GameEngine<SudokuState> {
  return {
    id: config.id,
    name: config.name,
    category: 'strategy',
    description: config.description,
    rules: config.rules,
    createInitialState(playerIds, options) {
      const players = normalizePlayers(playerIds)
      const rng = createRng((options?.seed ?? 1) + 811)
      const solution = pick(SUDOKU_SOLUTIONS, rng)
      const indices = shuffle(Array.from({ length: 16 }, (_, index) => index), rng)
      const givens = Array.from({ length: 16 }, () => false)
      for (const index of indices.slice(0, 8)) givens[index] = true
      return {
        gameId: config.id,
        status: 'playing',
        playerIds: players,
        currentPlayerId: players[0],
        turn: 0,
        seed: options?.seed ?? 1,
        difficulty: options?.difficulty ?? 'normal',
        solution: [...solution],
        board: solution.map((value, index) => (givens[index] ? value : null)),
        givens,
        scores: { [players[0]]: 0, [players[1]]: 0 },
      }
    },
    getView(state, viewerId) {
      const canAct =
        state.status === 'playing' && (viewerId === undefined || viewerId === state.currentPlayerId)
      const cells = state.board.map((value, index) => ({
        id: String(index),
        label: value === null ? '' : String(value),
        disabled: !canAct || state.givens[index] || value !== null,
        selected: state.selected === index,
        highlight: state.selected === index,
        tone: state.givens[index] ? ('muted' as const) : value !== null ? ('success' as const) : ('default' as const),
      }))
      const [a, b] = state.playerIds
      return {
        kind: 'grid',
        columns: 4,
        cells,
        aspect: 'square',
        prompt: state.message || 'Wähle ein leeres Feld und trage die richtige Zahl (1–4) ein.',
        hint: 'Jede Zahl darf in Zeile, Spalte und 2×2-Block nur einmal vorkommen.',
        options: [1, 2, 3, 4].map((value) => ({
          id: String(value),
          label: String(value),
          disabled: !canAct || state.selected === undefined,
          action: { type: 'choose', id: String(value) },
          tone: 'primary' as const,
        })),
        status: state.status === 'finished' ? 'Sudoku gelöst!' : 'Fülle das 4×4-Sudoku korrekt.',
        stats: [
          { label: 'Spieler 1', value: `${state.scores[a] ?? 0} Felder` },
          { label: 'Spieler 2', value: `${state.scores[b] ?? 0} Felder` },
        ],
      }
    },
    applyAction(state, playerId, action) {
      if (state.status !== 'playing') return { state, error: 'Das Spiel ist bereits beendet.' }
      if (playerId !== state.currentPlayerId) return { state, error: 'Du bist nicht am Zug.' }
      if (action.type === 'cell' && typeof action.id === 'string') {
        const index = Number(action.id)
        if (!Number.isInteger(index) || index < 0 || index >= 16) return { state, error: 'Feld existiert nicht.' }
        if (state.givens[index] || state.board[index] !== null) return { state, error: 'Dieses Feld ist bereits belegt.' }
        const next = cloneState(state)
        next.selected = index
        next.message = ''
        return { state: next }
      }
      if (action.type === 'choose' && typeof action.id === 'string') {
        if (state.selected === undefined) return { state, error: 'Wähle zuerst ein leeres Feld.' }
        const value = Number(action.id)
        if (![1, 2, 3, 4].includes(value)) return { state, error: 'Ungültige Zahl.' }
        const next = cloneState(state)
        const index = next.selected as number
        next.turn += 1
        if (next.solution[index] === value) {
          next.board[index] = value
          next.scores[playerId] = (next.scores[playerId] ?? 0) + 1
          next.message = 'Richtig eingetragen!'
        } else {
          next.message = `Falsch – ${value} passt nicht an diese Stelle.`
          next.currentPlayerId = nextPlayerId(next.playerIds, playerId)
        }
        next.selected = undefined
        if (next.board.every((cell) => cell !== null)) {
          next.status = 'finished'
          const [a, b] = next.playerIds
          if ((next.scores[a] ?? 0) === (next.scores[b] ?? 0)) next.draw = true
          else next.winnerId = (next.scores[a] ?? 0) > (next.scores[b] ?? 0) ? a : b
          next.message = 'Sudoku vollständig gelöst!'
        } else {
          const other = otherPlayerId(next.playerIds, playerId)
          const remaining = next.board.filter((cell) => cell === null).length
          if (next.currentPlayerId === playerId && remaining > 0) {
            // Correct entry keeps the turn; allow switching if the other player still has turns.
            next.currentPlayerId = other
          }
        }
        return { state: next }
      }
      return { state, error: 'Ungültige Aktion.' }
    },
    botMove(state, playerId) {
      if (state.status !== 'playing' || playerId !== state.currentPlayerId) return null
      if (state.selected === undefined) {
        const index = state.board.findIndex((value) => value === null)
        if (index < 0) return null
        return { type: 'cell', id: String(index) }
      }
      return { type: 'choose', id: String(state.solution[state.selected]) }
    },
    getResult(state) {
      if (state.status !== 'finished') return null
      return { winnerId: state.winnerId, draw: state.draw, reason: state.message }
    },
  }
}

// ---------------------------------------------------------------------------
// Token collector: Resource Race, Dungeon Tactics
// ---------------------------------------------------------------------------
interface CollectorState extends GameStateBase {
  rows: number
  cols: number
  resources: number[]
  positions: Record<string, number>
  collected: Record<string, number>
  roundsPerPlayer: number
  attempts: Record<string, number>
  playerSymbol: string
  resourceSymbol: string
}

export function createCollectorEngine(config: {
  id: string
  name: string
  description: string
  rules: string[]
  rows: number
  cols: number
  roundsPerPlayer?: number
  playerSymbol: string
  resourceSymbol: string
  maxResource?: number
}): GameEngine<CollectorState> {
  const total = config.rows * config.cols
  const roundsPerPlayer = config.roundsPerPlayer ?? 8
  const maxResource = config.maxResource ?? 5
  const isAdjacent = (from: number, to: number) => neighbors4(from, config.rows, config.cols).includes(to)
  const finish = (state: CollectorState) => {
    state.status = 'finished'
    const [a, b] = state.playerIds
    const c1 = state.collected[a] ?? 0
    const c2 = state.collected[b] ?? 0
    if (c1 === c2) state.draw = true
    else state.winnerId = c1 > c2 ? a : b
    state.message = state.draw ? 'Unentschieden!' : 'Schatzrunde beendet!'
  }
  return {
    id: config.id,
    name: config.name,
    category: 'strategy',
    description: config.description,
    rules: config.rules,
    createInitialState(playerIds, options) {
      const players = normalizePlayers(playerIds)
      const rng = createRng((options?.seed ?? 1) + 613)
      const resources = Array.from({ length: total }, (_, index) =>
        index === 0 || index === total - 1 ? 0 : randomInt(rng, 0, maxResource),
      )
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
        resources,
        positions: { [players[0]]: 0, [players[1]]: total - 1 },
        collected: { [players[0]]: 0, [players[1]]: 0 },
        roundsPerPlayer,
        attempts: { [players[0]]: 0, [players[1]]: 0 },
        playerSymbol: config.playerSymbol,
        resourceSymbol: config.resourceSymbol,
      }
    },
    getView(state, viewerId) {
      const canAct =
        state.status === 'playing' && (viewerId === undefined || viewerId === state.currentPlayerId)
      const currentPos = state.positions[state.currentPlayerId] ?? 0
      const moves = canAct ? new Set(neighbors4(currentPos, config.rows, config.cols)) : new Set<number>()
      const cells = Array.from({ length: total }, (_, index) => {
        const resources = state.resources[index] ?? 0
        const token = Object.entries(state.positions).find(([, pos]) => pos === index)
        const ownerIndex = token ? state.playerIds.indexOf(token[0]) : -1
        const marker = ownerIndex === 0 ? '🟦' : ownerIndex === 1 ? '🟥' : ''
        return {
          id: String(index),
          label: `${marker}${resources > 0 ? `${config.resourceSymbol}${resources}` : ''}` || '·',
          disabled: !canAct || !moves.has(index),
          highlight: moves.has(index),
          tone: moves.has(index) ? ('success' as const) : ('default' as const),
        }
      })
      const [a, b] = state.playerIds
      return {
        kind: 'grid',
        columns: state.cols,
        cells,
        aspect: 'square',
        prompt: state.message || 'Bewege deinen Token auf ein angrenzendes Feld und sammle Ressourcen.',
        status: state.status === 'finished' ? 'Spiel beendet.' : 'Sammle in deinen Zügen die meisten Ressourcen.',
        stats: [
          {
            label: 'Spieler 1',
            value: `${state.collected[a] ?? 0} ${config.resourceSymbol} · ${state.attempts[a] ?? 0}/${roundsPerPlayer}`,
          },
          {
            label: 'Spieler 2',
            value: `${state.collected[b] ?? 0} ${config.resourceSymbol} · ${state.attempts[b] ?? 0}/${roundsPerPlayer}`,
          },
        ],
      }
    },
    applyAction(state, playerId, action) {
      if (state.status !== 'playing') return { state, error: 'Das Spiel ist bereits beendet.' }
      if (playerId !== state.currentPlayerId) return { state, error: 'Du bist nicht am Zug.' }
      if (action.type !== 'cell' || typeof action.id !== 'string') return { state, error: 'Ungültiges Feld.' }
      const index = Number(action.id)
      if (!Number.isInteger(index) || index < 0 || index >= total) return { state, error: 'Feld existiert nicht.' }
      const currentPos = state.positions[playerId] ?? 0
      if (!isAdjacent(currentPos, index)) return { state, error: 'Du kannst nur ein angrenzendes Feld betreten.' }
      const next = cloneState(state)
      const reward = next.resources[index] ?? 0
      if (reward > 0) {
        next.collected[playerId] = (next.collected[playerId] ?? 0) + reward
        next.resources[index] = 0
      }
      next.positions[playerId] = index
      next.attempts[playerId] = (next.attempts[playerId] ?? 0) + 1
      next.turn += 1
      next.message = reward > 0 ? `${reward} ${config.resourceSymbol} eingesammelt!` : 'Leeres Feld.'
      const [a, b] = next.playerIds
      if (
        (next.attempts[a] ?? 0) >= roundsPerPlayer &&
        (next.attempts[b] ?? 0) >= roundsPerPlayer
      ) {
        finish(next)
      } else {
        next.currentPlayerId = nextPlayerId(next.playerIds, playerId)
      }
      return { state: next }
    },
    botMove(state, playerId) {
      if (state.status !== 'playing' || playerId !== state.currentPlayerId) return null
      const pos = state.positions[playerId] ?? 0
      const options = neighbors4(pos, config.rows, config.cols)
      if (options.length === 0) return null
      const rng = createRng(state.seed + state.turn * 37 + 7)
      const scored = options.map((index) => ({
        index,
        value: (state.resources[index] ?? 0) + rng() * 0.5,
      }))
      scored.sort((left, right) => right.value - left.value)
      return { type: 'cell', id: String(scored[0].index) }
    },
    getResult(state) {
      if (state.status !== 'finished') return null
      return { winnerId: state.winnerId, draw: state.draw, reason: state.message }
    },
  }
}
