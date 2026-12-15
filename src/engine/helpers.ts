import type { Difficulty } from './types.ts'

export function cloneState<T>(state: T): T {
  return structuredClone(state)
}

export function nextPlayerId(playerIds: string[], currentPlayerId: string): string {
  if (playerIds.length < 2) return playerIds[0]
  const index = playerIds.indexOf(currentPlayerId)
  return playerIds[(index + 1) % playerIds.length]
}

export function otherPlayerId(playerIds: string[], playerId: string): string {
  return playerIds.find((id) => id !== playerId) ?? playerId
}

export function createRng(seed: number): () => number {
  let value = seed >>> 0
  return () => {
    value = (value + 0x6d2b79f5) >>> 0
    let t = value
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

export function randomInt(rng: () => number, min: number, max: number): number {
  return Math.floor(rng() * (max - min + 1)) + min
}

export function shuffle<T>(items: T[], rng: () => number): T[] {
  const copy = [...items]
  for (let i = copy.length - 1; i > 0; i -= 1) {
    const j = Math.floor(rng() * (i + 1))
    ;[copy[i], copy[j]] = [copy[j], copy[i]]
  }
  return copy
}

export function pick<T>(items: T[], rng: () => number): T {
  return items[Math.floor(rng() * items.length)]
}

export function pickWrong<T extends { id: string }>(
  options: T[],
  correctId: string,
  rng: () => number,
): T {
  const wrong = options.filter((option) => option.id !== correctId)
  return pick(wrong.length > 0 ? wrong : options, rng)
}

export function botAccuracy(difficulty: Difficulty | undefined): number {
  if (difficulty === 'easy') return 0.45
  if (difficulty === 'hard') return 0.94
  return 0.72
}

export function formatDuration(ms: number): string {
  if (ms < 1000) return `${Math.round(ms)} ms`
  return `${(ms / 1000).toFixed(2)} s`
}

export function winnerFromScores(
  playerIds: string[],
  scores: Record<string, number>,
): { winnerId?: string; draw: boolean } {
  const [a, b] = playerIds
  const scoreA = scores[a] ?? 0
  const scoreB = scores[b] ?? 0
  if (scoreA === scoreB) return { draw: true }
  return { winnerId: scoreA > scoreB ? a : b, draw: false }
}
