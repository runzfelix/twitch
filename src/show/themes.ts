import { GAMES } from '../../games.ts'

export const SHOW_PATTERNS = [
  'grid',
  'rings',
  'bars',
  'waves',
  'stars',
  'orbit',
  'diamonds',
  'triangles',
  'rain',
  'tunnel',
] as const

export type ShowPattern = (typeof SHOW_PATTERNS)[number]

export interface ShowTheme {
  gameId: string
  gameName: string
  index: number
  sceneName: string
  accent: string
  accent2: string
  accent3: string
  bgFrom: string
  bgTo: string
  glow: string
  pattern: ShowPattern
}

const SCENE_WORDS_A = [
  'Neon',
  'Crystal',
  'Nebula',
  'Prism',
  'Pulse',
  'Vortex',
  'Aurora',
  'Quantum',
  'Zenith',
  'Ember',
]

const SCENE_WORDS_B = ['Grid', 'Arena', 'Circuit', 'Drift', 'Horizon']

function hslToHex(hue: number, saturation: number, lightness: number): string {
  const s = saturation / 100
  const l = lightness / 100
  const c = (1 - Math.abs(2 * l - 1)) * s
  const h = ((hue % 360) + 360) % 360
  const x = c * (1 - Math.abs(((h / 60) % 2) - 1))
  const m = l - c / 2
  let r = 0
  let g = 0
  let b = 0
  if (h < 60) [r, g, b] = [c, x, 0]
  else if (h < 120) [r, g, b] = [x, c, 0]
  else if (h < 180) [r, g, b] = [0, c, x]
  else if (h < 240) [r, g, b] = [0, x, c]
  else if (h < 300) [r, g, b] = [x, 0, c]
  else [r, g, b] = [c, 0, x]
  const channel = (value: number) =>
    Math.round((value + m) * 255)
      .toString(16)
      .padStart(2, '0')
  return `#${channel(r)}${channel(g)}${channel(b)}`
}

/**
 * Every one of the 50 catalog games gets its own appearance: unique color
 * palette, scene name and animated backdrop pattern. The golden-angle hue
 * rotation spreads the palettes evenly around the color wheel.
 */
export const SHOW_THEMES: ShowTheme[] = GAMES.map((game, index) => {
  const hue = (258 + index * 137.508) % 360
  const hue2 = (hue + 58) % 360
  const hue3 = (hue + 188) % 360
  const bgHue = (hue + 225) % 360
  return {
    gameId: game.id,
    gameName: game.name,
    index,
    sceneName: `${SCENE_WORDS_A[index % SCENE_WORDS_A.length]} ${SCENE_WORDS_B[Math.floor(index / SCENE_WORDS_A.length) % SCENE_WORDS_B.length]}`,
    accent: hslToHex(hue, 96, 66),
    accent2: hslToHex(hue2, 92, 62),
    accent3: hslToHex(hue3, 94, 72),
    bgFrom: hslToHex(bgHue, 48, 9),
    bgTo: hslToHex((bgHue + 42) % 360, 58, 4),
    glow: `hsla(${hue.toFixed(1)}, 96%, 62%, 0.42)`,
    pattern: SHOW_PATTERNS[index % SHOW_PATTERNS.length],
  }
})

export function getShowTheme(gameId: string | undefined): ShowTheme {
  if (gameId) {
    const found = SHOW_THEMES.find((theme) => theme.gameId === gameId)
    if (found) return found
  }
  return SHOW_THEMES[0]
}
