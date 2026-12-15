export function expectedScore(ratingA: number, ratingB: number): number {
  return 1 / (1 + 10 ** ((ratingB - ratingA) / 400))
}

export function eloUpdate(
  ratingA: number,
  ratingB: number,
  aWon: boolean,
  kFactor = 32,
): { a: number; b: number } {
  const expectedA = expectedScore(ratingA, ratingB)
  const expectedB = 1 - expectedA
  return {
    a: Math.round(ratingA + kFactor * ((aWon ? 1 : 0) - expectedA)),
    b: Math.round(ratingB + kFactor * ((aWon ? 0 : 1) - expectedB)),
  }
}
