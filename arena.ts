import { GAMES } from './games.ts'
import { getEngine } from './src/engine/index.ts'
import type { GameEngine, GameStateBase } from './src/engine/types.ts'
import type {
  ArenaLeaderboardEntry,
  ArenaMatchSummary,
  ArenaPlayerInfo,
  ArenaSnapshot,
} from './src/types.ts'

const ARENA_BOTS: ArenaPlayerInfo[] = [
  { id: 'arena-nova', name: 'Nova' },
  { id: 'arena-vega', name: 'Vega' },
  { id: 'arena-orion', name: 'Orion' },
  { id: 'arena-lyra', name: 'Lyra' },
  { id: 'arena-atlas', name: 'Atlas' },
  { id: 'arena-mira', name: 'Mira' },
]

const MAX_HISTORY = 8
const MAX_ACTIONS_PER_MATCH = 800

export interface ArenaDirectorOptions {
  stepMs?: number
  enabled?: boolean
  onUpdate?: (snapshot: ArenaSnapshot) => void
  now?: () => number
}

interface CurrentArenaMatch {
  matchId: string
  round: number
  gameIndex: number
  gameId: string
  gameName: string
  gameCategory: ArenaSnapshot['gameCategory']
  engine: GameEngine<GameStateBase>
  state: GameStateBase
  playerIds: [string, string]
  startedAt: number
  lastMoveAt: number
  finishedAt?: number
  actionCount: number
  lastAction?: { playerId: string; action: { type: string; [key: string]: unknown }; at: number }
  resultText: string
}

/**
 * Server-side, client-independent arena director.
 *
 * It continuously plays every game in the catalog bot-vs-bot. It never relies on
 * open browser tabs, sockets, timers in the frontend or requestAnimationFrame,
 * so the arena keeps running for the whole stream even when nobody is watching.
 */
export class ArenaDirector {
  private readonly stepMs: number
  private readonly enabled: boolean
  private readonly onUpdate?: (snapshot: ArenaSnapshot) => void
  private readonly now: () => number
  private timer: ReturnType<typeof setInterval> | null = null
  private current: CurrentArenaMatch | null = null
  private round = 0
  private holdTicks = 0
  private totalMatches = 0
  private totalTurns = 0
  private errors = 0
  private lastError: string | undefined
  private history: ArenaMatchSummary[] = []
  private readonly leaderboard: ArenaLeaderboardEntry[] = ARENA_BOTS.map((bot) => ({
    id: bot.id,
    name: bot.name,
    wins: 0,
    draws: 0,
    losses: 0,
    games: 0,
  }))

  constructor(options: ArenaDirectorOptions = {}) {
    const requestedStep = Number(options.stepMs ?? 1100)
    this.stepMs = Math.max(25, Number.isFinite(requestedStep) ? Math.round(requestedStep) : 1100)
    this.enabled = options.enabled ?? true
    this.onUpdate = options.onUpdate
    this.now = options.now ?? Date.now
    this.beginNextMatch()
  }

  start() {
    if (!this.enabled || this.timer) return
    this.timer = setInterval(() => {
      try {
        this.step()
      } catch (error) {
        this.recordError(error)
      }
    }, this.stepMs)
    // The HTTP server keeps the process alive; the timer itself should not.
    this.timer.unref?.()
  }

  stop() {
    if (this.timer) {
      clearInterval(this.timer)
      this.timer = null
    }
  }

  isRunning() {
    return Boolean(this.timer)
  }

  /**
   * Cheap state summary for long-running monitoring/tests without building a
   * full serialized snapshot (which computes the engine view).
   */
  getDiagnostics() {
    return {
      round: this.round,
      gameId: this.current?.gameId ?? '',
      status: this.current?.state.status ?? 'finished',
      totalMatches: this.totalMatches,
      totalTurns: this.totalTurns,
      errors: this.errors,
      lastError: this.lastError,
      historyLength: this.history.length,
      leaderboardLength: this.leaderboard.length,
      leaderboardGames: this.leaderboard.reduce((sum, entry) => sum + entry.games, 0),
    }
  }

  step() {
    if (!this.enabled) return
    if (!this.current) {
      this.beginNextMatch()
      return
    }

    if (this.current.state.status === 'finished') {
      if (this.holdTicks > 1) {
        this.holdTicks -= 1
        return
      }
      this.beginNextMatch()
      return
    }

    const current = this.current
    const state = current.state
    const actingPlayer = state.currentPlayerId
    let action = null as ReturnType<GameEngine<GameStateBase>['botMove']>
    try {
      action = current.engine.botMove(state, actingPlayer)
    } catch (error) {
      this.recordError(error)
    }

    if (!action) {
      if (!this.lastError) this.recordError(new Error(`${current.gameName}: Bot lieferte keinen Zug`))
      this.skipCurrentMatch('Kein gültiger Bot-Zug – nächstes Spiel startet.')
      return
    }

    let outcome
    try {
      outcome = current.engine.applyAction(state, actingPlayer, action)
    } catch (error) {
      this.recordError(error)
      this.skipCurrentMatch('Ungültiger Zug – nächstes Spiel startet.')
      return
    }

    if (outcome.error) {
      this.recordError(new Error(`${current.gameName}: ${outcome.error}`))
      this.skipCurrentMatch('Zug abgelehnt – nächstes Spiel startet.')
      return
    }

    const at = this.now()
    current.state = outcome.state
    current.actionCount += 1
    current.lastMoveAt = at
    current.lastAction = { playerId: actingPlayer, action, at }
    this.totalTurns += 1
    current.resultText = ''

    if (current.state.status === 'finished' || current.actionCount >= MAX_ACTIONS_PER_MATCH) {
      if (current.state.status !== 'finished') {
        this.recordError(new Error(`${current.gameName}: Zuglimit nach ${MAX_ACTIONS_PER_MATCH} Aktionen erreicht`))
      }
      this.finishCurrentMatch()
    } else if (current.engine.getResult(current.state)) {
      this.finishCurrentMatch()
    }
    this.emit()
  }

  getSnapshot(): ArenaSnapshot {
    const current = this.current
    if (!current) {
      throw new Error('ArenaDirector has no active match')
    }
    const view = current.engine.getView(current.state, current.state.currentPlayerId)
    const result = current.engine.getResult(current.state)
    const winnerId = current.state.winnerId
    const winnerName = winnerId ? this.botName(winnerId) : undefined
    const players = current.playerIds.map((id) => ({ id, name: this.botName(id) }))
    const upcoming = Array.from({ length: 5 }, (_, offset) => {
      const game = GAMES[(current.gameIndex + 1 + offset) % GAMES.length]
      return { gameId: game.id, gameName: game.name }
    })
    const snapshot: ArenaSnapshot = {
      enabled: this.enabled,
      running: this.isRunning(),
      matchId: current.matchId,
      round: current.round,
      gameId: current.gameId,
      gameName: current.gameName,
      gameCategory: current.gameCategory,
      gameIndex: current.gameIndex,
      gameCount: GAMES.length,
      playerIds: [...current.playerIds],
      players,
      viewerId: current.state.currentPlayerId,
      gameState: current.state,
      view,
      status: current.state.status,
      resultText:
        current.resultText ||
        result?.reason ||
        current.state.message ||
        (current.state.status === 'finished' ? 'Spiel beendet.' : ''),
      turn: current.state.turn,
      actionCount: current.actionCount,
      startedAt: current.startedAt,
      lastMoveAt: current.lastMoveAt,
      stepMs: this.stepMs,
      totalMatches: this.totalMatches,
      totalTurns: this.totalTurns,
      errors: this.errors,
      leaderboard: this.leaderboard.map((entry) => ({ ...entry })),
      history: this.history.map((entry) => ({ ...entry })),
      upcoming,
    }
    if (current.lastAction) snapshot.lastAction = { ...current.lastAction }
    if (current.finishedAt !== undefined) snapshot.finishedAt = current.finishedAt
    if (winnerId) {
      snapshot.winnerId = winnerId
      snapshot.winnerName = winnerName
    }
    if (current.state.draw) snapshot.draw = true
    if (this.lastError) snapshot.lastError = this.lastError
    return snapshot
  }

  private beginNextMatch() {
    this.round += 1
    const gameIndex = (this.round - 1) % GAMES.length
    const game = GAMES[gameIndex]
    const engine = getEngine(game.id)
    if (!engine) {
      this.recordError(new Error(`Keine Engine für ${game.id}`))
      this.beginNextMatch()
      return
    }

    const firstIndex = (this.round - 1) % ARENA_BOTS.length
    const secondIndex = (firstIndex + 1 + ((this.round - 1) % (ARENA_BOTS.length - 1))) % ARENA_BOTS.length
    const first = ARENA_BOTS[firstIndex]
    const second = ARENA_BOTS[secondIndex === firstIndex ? (secondIndex + 1) % ARENA_BOTS.length : secondIndex]
    const playerIds: [string, string] = [first.id, second.id]
    const seed = ((Math.imul(this.round, 2654435761) >>> 0) % 900_000) + 1
    const state = engine.createInitialState(playerIds, { seed, difficulty: 'normal' })
    const now = this.now()
    this.current = {
      matchId: `arena-${this.round}-${game.id}`,
      round: this.round,
      gameIndex,
      gameId: game.id,
      gameName: game.name,
      gameCategory: game.category,
      engine,
      state,
      playerIds,
      startedAt: now,
      lastMoveAt: now,
      actionCount: 0,
      resultText: '',
    }
    this.holdTicks = 0
    this.emit()
  }

  private finishCurrentMatch() {
    const current = this.current
    if (!current) return
    const finishedAt = this.now()
    current.finishedAt = finishedAt
    if (current.state.status !== 'finished') {
      // Watchdog: a stuck match must never block the always-on arena.
      current.state = { ...current.state, status: 'finished', message: 'Arena-Watchdog: Spiel beendet.' }
    }
    const result = current.engine.getResult(current.state)
    const winnerId = result?.winnerId ?? current.state.winnerId
    const draw = Boolean(result?.draw ?? current.state.draw) || !winnerId
    const winnerName = winnerId ? this.botName(winnerId) : undefined
    const resultText =
      result?.reason ||
      current.state.message ||
      (draw ? 'Unentschieden!' : `${winnerName ?? 'Bot'} gewinnt!`)

    for (const playerId of current.playerIds) {
      const entry = this.leaderboard.find((candidate) => candidate.id === playerId)
      if (!entry) continue
      entry.games += 1
      if (draw) entry.draws += 1
      else if (playerId === winnerId) entry.wins += 1
      else entry.losses += 1
    }

    const summary: ArenaMatchSummary = {
      matchId: current.matchId,
      round: current.round,
      gameId: current.gameId,
      gameName: current.gameName,
      draw,
      resultText,
      finishedAt,
      turns: current.actionCount,
    }
    if (winnerId) {
      summary.winnerId = winnerId
      summary.winnerName = winnerName
    }
    this.history = [summary, ...this.history].slice(0, MAX_HISTORY)
    current.resultText = resultText
    this.totalMatches += 1
    this.holdTicks = 2
  }

  private skipCurrentMatch(resultText: string) {
    const current = this.current
    if (current) {
      const finishedAt = this.now()
      current.finishedAt = finishedAt
      current.resultText = resultText
      this.history = [
        {
          matchId: current.matchId,
          round: current.round,
          gameId: current.gameId,
          gameName: current.gameName,
          draw: true,
          resultText,
          finishedAt,
          turns: current.actionCount,
        },
        ...this.history,
      ].slice(0, MAX_HISTORY)
      this.totalMatches += 1
    }
    this.beginNextMatch()
  }

  private botName(id: string): string {
    return ARENA_BOTS.find((bot) => bot.id === id)?.name ?? id
  }

  private recordError(error: unknown) {
    this.errors += 1
    this.lastError = error instanceof Error ? error.message : String(error)
    console.error('[arena]', this.lastError)
  }

  private emit() {
    if (!this.enabled || !this.onUpdate || !this.current) return
    try {
      this.onUpdate(this.getSnapshot())
    } catch (error) {
      console.error('[arena] update listener failed:', error instanceof Error ? error.message : error)
    }
  }
}

export function createArenaDirector(options: ArenaDirectorOptions = {}): ArenaDirector {
  return new ArenaDirector(options)
}
