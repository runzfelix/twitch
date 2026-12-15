import type { GameCategory } from '../types.ts'

export type Difficulty = 'easy' | 'normal' | 'hard'

export interface GameAction {
  type: string
  [key: string]: unknown
}

export interface GameResult {
  winnerId?: string
  draw?: boolean
  reason?: string
}

export interface GameViewCell {
  id: string
  label?: string
  sublabel?: string
  disabled?: boolean
  selected?: boolean
  highlight?: boolean
  hidden?: boolean
  tone?: 'default' | 'accent' | 'success' | 'danger' | 'warning' | 'muted'
}

export interface GameViewOption {
  id: string
  label: string
  sublabel?: string
  action?: GameAction
  disabled?: boolean
  tone?: 'default' | 'primary' | 'danger' | 'success'
}

export interface GameViewStat {
  label: string
  value: string
}

export interface GameView {
  kind: 'grid' | 'choice' | 'input'
  columns?: number
  cells?: GameViewCell[]
  aspect?: 'square' | 'wide' | 'fill'
  prompt?: string
  options?: GameViewOption[]
  inputPlaceholder?: string
  stats?: GameViewStat[]
  progress?: { current: number; total: number }
  status: string
  hint?: string
}

export interface GameStateBase {
  gameId: string
  status: 'playing' | 'finished'
  playerIds: string[]
  currentPlayerId: string
  turn: number
  winnerId?: string
  draw?: boolean
  message?: string
  seed: number
  difficulty?: Difficulty
}

export interface GameEngine<S extends GameStateBase = GameStateBase> {
  id: string
  name: string
  category: GameCategory
  description: string
  rules: string[]
  createInitialState(
    playerIds: string[],
    options?: { seed?: number; difficulty?: Difficulty },
  ): S
  getView(state: S, viewerId?: string): GameView
  applyAction(state: S, playerId: string, action: GameAction): { state: S; error?: string }
  botMove(state: S, playerId: string): GameAction | null
  getResult(state: S): GameResult | null
}

export interface ChoiceQuestion {
  prompt: string
  hint?: string
  options: Array<{ id: string; label: string; sublabel?: string }>
  correctId: string
  successText?: string
}
