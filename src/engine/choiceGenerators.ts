import { pick, randomInt, shuffle } from './helpers.ts'
import type { ChoiceQuestion } from './types.ts'

function buildQuestion(
  prompt: string,
  correct: string,
  wrongs: string[],
  rng: () => number,
  extra: { hint?: string; successText?: string } = {},
): ChoiceQuestion {
  const uniqueWrongs = [...new Set(wrongs.filter((label) => label !== correct))].slice(0, 3)
  const labels = shuffle([correct, ...uniqueWrongs], rng)
  const options = labels.map((label, index) => ({ id: `opt-${index}`, label }))
  const correctIndex = labels.indexOf(correct)
  return {
    prompt,
    options,
    correctId: options[Math.max(0, correctIndex)]?.id ?? options[0].id,
    ...extra,
  }
}

export const pongDuelQuestion = (rng: () => number): ChoiceQuestion => {
  const side = pick(['links', 'mitte', 'rechts'] as const, rng)
  const height = randomInt(rng, 1, 9)
  const targetLabel = side === 'links' ? 'Schläger links' : side === 'rechts' ? 'Schläger rechts' : 'Schläger in die Mitte'
  return buildQuestion(
    `Pong Duel: Der Ball fliegt auf Höhe ${height}/10 auf die ${side} Seite zu. Wo positionierst du deinen Schläger?`,
    targetLabel,
    ['Schläger links', 'Schläger in die Mitte', 'Schläger rechts'],
    rng,
    { hint: 'Lies die Flugbahn und decke die richtige Seite ab.', successText: 'Perfekt getroffen!' },
  )
}

export const snakeQuestion = (rng: () => number): ChoiceQuestion => {
  const horizontal = rng() < 0.5
  const row = randomInt(rng, 0, 7)
  const col = randomInt(rng, 0, 7)
  let foodRow = row
  let foodCol = col
  let correct = ''
  if (horizontal) {
    const leftSpace = col
    const rightSpace = 7 - col
    let goLeft = rng() < 0.5
    if (leftSpace === 0) goLeft = false
    if (rightSpace === 0) goLeft = true
    if (goLeft) {
      foodCol = randomInt(rng, 0, col - 1)
      correct = 'Links'
    } else {
      foodCol = randomInt(rng, col + 1, 7)
      correct = 'Rechts'
    }
  } else {
    const upSpace = row
    const downSpace = 7 - row
    let goUp = rng() < 0.5
    if (upSpace === 0) goUp = false
    if (downSpace === 0) goUp = true
    if (goUp) {
      foodRow = randomInt(rng, 0, row - 1)
      correct = 'Oben'
    } else {
      foodRow = randomInt(rng, row + 1, 7)
      correct = 'Unten'
    }
  }
  return buildQuestion(
    `Snake: Kopf bei Zeile ${row + 1}, Spalte ${col + 1}. Das Futter liegt bei Zeile ${foodRow + 1}, Spalte ${foodCol + 1}. Welche Richtung bringt dich direkt zum Futter?`,
    correct,
    ['Oben', 'Unten', 'Links', 'Rechts'],
    rng,
    { hint: 'Bleibe im Spielfeld und bewege dich direkt auf das Futter zu.', successText: 'Lecker! Richtig gezogen.' },
  )
}

export const flappyDashQuestion = (rng: () => number): ChoiceQuestion => {
  const gapStart = randomInt(rng, 0, 4)
  const gapEnd = gapStart + 2
  const bird = randomInt(rng, 0, 7)
  const correct = bird < gapStart ? 'Steigen' : bird > gapEnd ? 'Sinken' : 'Geradeaus'
  return buildQuestion(
    `Flappy Dash: Der Vogel ist auf Höhe ${bird + 1}/8. Die Lücke liegt zwischen Höhe ${gapStart + 1} und ${gapEnd + 1}. Was tust du?`,
    correct,
    ['Steigen', 'Geradeaus', 'Sinken'],
    rng,
    { hint: 'Fliege in die Mitte der Lücke.', successText: 'Sauber durchgeflogen!' },
  )
}

const RACER_SCENARIOS: Array<{ prompt: string; correct: string; wrongs: string[] }> = [
  {
    prompt: 'Racer 2D: Eine enge Kurve kommt, die Ideallinie liegt weit außen. Was ist die beste Reaktion?',
    correct: 'Vor der Kurve nach außen lenken und spät einlenken',
    wrongs: ['Mitten in der Kurve voll beschleunigen', 'Sofort quer über die Strecke bremsen', 'Einfach geradeaus weiterfahren'],
  },
  {
    prompt: 'Racer 2D: Ein Gegner bremst direkt vor dir. Wie überholst du sicher?',
    correct: 'Seite wechseln und mit Überschuss vorbeiziehen',
    wrongs: ['Direkt hinten auffahren', 'In den Gegenverkehr ausweichen', 'Auf die Bremse treten und stehen bleiben'],
  },
  {
    prompt: 'Racer 2D: Deine Reifen verlieren in einer langen Kurve Haftung. Was hilft?',
    correct: 'Sanft vom Gas gehen und die Lenkung stabil halten',
    wrongs: ['Vollgas geben und hart einlenken', 'Lenkung schnell hin und her reißen', 'Handbremse ziehen'],
  },
  {
    prompt: 'Racer 2D: Die Ziellinie ist knapp vor dir, aber dein Tank ist fast leer. Was tust du?',
    correct: 'Mit gleichmäßigem Tempo ins Ziel fahren',
    wrongs: ['Wild beschleunigen und Risiko eingehen', 'Anhalten und nachtanken', 'Rückwärts ausrollen'],
  },
]

export const racer2dQuestion = (rng: () => number): ChoiceQuestion => {
  const scenario = pick(RACER_SCENARIOS, rng)
  return buildQuestion(scenario.prompt, scenario.correct, scenario.wrongs, rng, {
    hint: 'Sicheres und flüssiges Fahren gewinnt.',
    successText: 'Starke Kurvenfahrt!',
  })
}

export const tankArenaQuestion = (rng: () => number): ChoiceQuestion => {
  const horizontal = rng() < 0.5
  const row = randomInt(rng, 0, 4)
  const col = randomInt(rng, 0, 4)
  let enemyRow = row
  let enemyCol = col
  let correct = ''
  if (horizontal) {
    const left = col > 0 && (col === 4 || rng() < 0.5)
    if (left) {
      enemyCol = randomInt(rng, 0, col - 1)
      correct = 'Westen'
    } else {
      enemyCol = randomInt(rng, col + 1, 4)
      correct = 'Osten'
    }
  } else {
    const up = row > 0 && (row === 4 || rng() < 0.5)
    if (up) {
      enemyRow = randomInt(rng, 0, row - 1)
      correct = 'Norden'
    } else {
      enemyRow = randomInt(rng, row + 1, 4)
      correct = 'Süden'
    }
  }
  return buildQuestion(
    `Tank Arena: Dein Panzer steht auf Feld (${row + 1}, ${col + 1}), der Gegner auf (${enemyRow + 1}, ${enemyCol + 1}). In welche Richtung zielst du?`,
    correct,
    ['Norden', 'Süden', 'Westen', 'Osten'],
    rng,
    { hint: 'Die Gegner stehen in derselben Reihe oder Spalte.', successText: 'Volltreffer!' },
  )
}

export const laserMazeQuestion = (rng: () => number): ChoiceQuestion => {
  const incoming = pick(['links', 'rechts'] as const, rng)
  const exit = pick(['oben', 'unten'] as const, rng)
  const correct = (incoming === 'links') === (exit === 'oben') ? '/' : '\\'
  const wrong = correct === '/' ? '\\' : '/'
  return buildQuestion(
    `Laser Maze: Der Laser kommt von ${incoming} und soll nach ${exit} umgelenkt werden. Welchen Spiegel stellst du auf?`,
    correct,
    [wrong],
    rng,
    { hint: 'Ein / lenkt einen von links kommenden Strahl nach oben, ein \\ nach unten.', successText: 'Lichtstrahl trifft das Ziel!' },
  )
}

const PATTERN_CYCLES = [
  ['⬆️', '➡️', '⬇️', '⬅️'],
  ['🔺', '🔵', '🟩'],
  ['🍎', '🍌', '🍇', '🍓'],
  ['●', '▲', '■', '◆', '★'],
]

export const patternPathQuestion = (rng: () => number): ChoiceQuestion => {
  const cycle = pick(PATTERN_CYCLES, rng)
  const offset = randomInt(rng, 0, cycle.length - 1)
  const shown = Array.from({ length: 6 }, (_, index) => cycle[(offset + index) % cycle.length])
  const next = cycle[(offset + 6) % cycle.length]
  const options = shuffle(cycle, rng)
  const questionOptions = options.map((label, index) => ({ id: `opt-${index}`, label }))
  const correct = questionOptions[options.indexOf(next)]
  return {
    prompt: `Pattern Path: Welches Symbol setzt das Muster fort?\n${shown.join('  ')}  →  ?`,
    options: questionOptions,
    correctId: correct.id,
    hint: 'Suche den sich wiederholenden Zyklus.',
    successText: 'Muster erkannt!',
  }
}

const COUNT_COLORS = ['🟥', '🟦', '🟨', '🟩']

export const colorCountQuestion = (rng: () => number): ChoiceQuestion => {
  const total = randomInt(rng, 8, 12)
  const sequence = Array.from({ length: total }, () => pick(COUNT_COLORS, rng))
  const target = pick(COUNT_COLORS, rng)
  if (!sequence.includes(target)) sequence[randomInt(rng, 0, total - 1)] = target
  const count = sequence.filter((color) => color === target).length
  const wrongValues = [...new Set([count + 1, count - 1, count + 2, count - 2])].filter(
    (value) => value >= 1 && value <= total && value !== count,
  )
  const options = shuffle([count, ...wrongValues.slice(0, 3)], rng).map((value, index) => ({
    id: `opt-${index}`,
    label: String(value),
  }))
  const correct = options.find((option) => option.label === String(count)) as { id: string }
  return {
    prompt: `Color Count: Wie oft kommt ${target} vor?\n${sequence.join(' ')}`,
    options,
    correctId: correct.id,
    hint: 'Zähle ruhig von links nach rechts.',
    successText: 'Genau gezählt!',
  }
}

const STROOP_COLORS = [
  { name: 'ROT', emoji: '🟥' },
  { name: 'BLAU', emoji: '🟦' },
  { name: 'GRÜN', emoji: '🟩' },
  { name: 'GELB', emoji: '🟨' },
]

export const colorReflexQuestion = (rng: () => number): ChoiceQuestion => {
  const word = pick(STROOP_COLORS, rng)
  const ink = pick(STROOP_COLORS, rng)
  return buildQuestion(
    `Color Reflex: Das Wort „${word.name}“ ist in ${ink.name} ${ink.emoji} geschrieben. Nenne die SCHRIFTFARBE, nicht das Wort!`,
    ink.name,
    STROOP_COLORS.map((color) => color.name),
    rng,
    { hint: 'Ignoriere die Wortbedeutung und achte auf die Schriftfarbe.', successText: 'Stark – nicht getäuscht!' },
  )
}

export const goNoGoQuestion = (rng: () => number): ChoiceQuestion => {
  const green = rng() < 0.55
  const prompt = green
    ? 'Go No Go: 🟢 GRÜNES SIGNAL – JETZT reagieren!'
    : 'Go No Go: 🔴 ROTES SIGNAL – bloß nicht tippen!'
  return buildQuestion(
    prompt,
    green ? 'Tippen' : 'Warten',
    ['Tippen', 'Warten'],
    rng,
    { hint: 'Nur auf Grün reagieren.', successText: green ? 'Schnell reagiert!' : 'Geduld bewahrt!' },
  )
}

const BALANCE_OPTIONS = ['Nach links lehnen', 'Stabilisieren', 'Nach rechts lehnen']

export const balanceBeamQuestion = (rng: () => number): ChoiceQuestion => {
  const pos = randomInt(rng, 0, 10)
  const correct = pos < 5 ? 'Nach rechts lehnen' : pos > 5 ? 'Nach links lehnen' : 'Stabilisieren'
  const sideText = pos < 5 ? 'links' : pos > 5 ? 'rechts' : 'in der Mitte'
  return buildQuestion(
    `Balance Beam: Der Schwerpunkt liegt bei ${pos}/10, also ${sideText}. Welche Aktion hält die Balance?`,
    correct,
    BALANCE_OPTIONS,
    rng,
    { hint: 'Lehne dich zur Gegenseite, wenn der Schwerpunkt ausschlägt.', successText: 'Balance gehalten!' },
  )
}

export const towerDefenseQuestion = (rng: () => number): ChoiceQuestion => {
  const hp = randomInt(rng, 12, 60)
  const dmg = randomInt(rng, 4, 12)
  const hits = Math.ceil(hp / dmg)
  const values = [...new Set([hits, hits + 1, hits - 1, hits + 2, hits - 2])].filter((value) => value >= 1)
  const options = shuffle(values.slice(0, 4), rng)
  const mapped = options.map((value, index) => ({ id: `opt-${index}`, label: String(value) }))
  const correct = mapped.find((option) => option.label === String(hits)) as { id: string }
  return {
    prompt: `Tower Defense – Wellenplanung: Ein Gegner hat ${hp} Lebenspunkte. Ein Turm macht ${dmg} Schaden pro Treffer. Wie viele Treffer sind mindestens nötig?`,
    options: mapped,
    correctId: correct.id,
    hint: 'Aufrunden: Jeder angefangene Treffer zählt.',
    successText: 'Welle effizient geplant!',
  }
}

const CHESS_FILES = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h']

function chessPieceMoveCount(piece: string, row: number, col: number): number {
  if (piece === 'Springer') {
    return [
      [-2, -1], [-2, 1], [-1, -2], [-1, 2], [1, -2], [1, 2], [2, -1], [2, 1],
    ].filter(([dr, dc]) => {
      const nr = row + dr
      const nc = col + dc
      return nr >= 0 && nr < 8 && nc >= 0 && nc < 8
    }).length
  }
  if (piece === 'König') {
    let count = 0
    for (let dr = -1; dr <= 1; dr += 1) {
      for (let dc = -1; dc <= 1; dc += 1) {
        if (dr === 0 && dc === 0) continue
        if (row + dr >= 0 && row + dr < 8 && col + dc >= 0 && col + dc < 8) count += 1
      }
    }
    return count
  }
  let bishop = 0
  for (const [dr, dc] of [[-1, -1], [-1, 1], [1, -1], [1, 1]]) {
    let nr = row + dr
    let nc = col + dc
    while (nr >= 0 && nr < 8 && nc >= 0 && nc < 8) {
      bishop += 1
      nr += dr
      nc += dc
    }
  }
  if (piece === 'Läufer') return bishop
  return 14 + bishop
}

export const chessTacticQuestion = (rng: () => number): ChoiceQuestion => {
  const piece = pick(['Springer', 'Läufer', 'Dame', 'König'], rng)
  const row = randomInt(rng, 0, 7)
  const col = randomInt(rng, 0, 7)
  const count = chessPieceMoveCount(piece, row, col)
  const square = `${CHESS_FILES[col]}${row + 1}`
  const wrongs = [...new Set([count + 1, count - 1, count + 2, count - 2])].filter((value) => value >= 1 && value <= 27)
  const values = shuffle([count, ...wrongs.slice(0, 3)], rng)
  const options = values.map((value, index) => ({ id: `opt-${index}`, label: `${value} Felder` }))
  const correct = options.find((option) => option.label === `${count} Felder`) as { id: string }
  return {
    prompt: `Schach Taktik: Ein ${piece} steht auf ${square}. Wie viele Felder erreicht er auf einem leeren 8×8-Brett?`,
    options,
    correctId: correct.id,
    hint: 'Zähle nur legale Zielfelder innerhalb des Bretts.',
    successText: 'Taktisch korrekt!',
  }
}

const CHESS_PUZZLES = [
  {
    prompt: 'Chess Puzzle: Weiß hat König g6 und Dame f6, Schwarz nur König h8. Welcher Zug setzt sofort matt?',
    correct: 'Dg7#',
    wrongs: ['Dh6+', 'Df8+', 'Qe7'],
  },
  {
    prompt: 'Chess Puzzle: Weiß hat König g1 und Turm a1, Schwarz König g8 mit Bauern f7, g7, h7. Welcher Zug setzt matt?',
    correct: 'Ta8#',
    wrongs: ['Ta7', 'Th1', 'Tf1'],
  },
  {
    prompt: 'Chess Puzzle: Weiß hat König f6 und Dame g6, Schwarz nur König h8. Welcher Zug setzt sofort matt?',
    correct: 'Dg7#',
    wrongs: ['Dh6+', 'Dg8+', 'Df7'],
  },
]

export const chessPuzzleQuestion = (rng: () => number): ChoiceQuestion => {
  const puzzle = pick(CHESS_PUZZLES, rng)
  return buildQuestion(puzzle.prompt, puzzle.correct, puzzle.wrongs, rng, {
    hint: 'Achte darauf, dass der gegnerische König fliehen kann oder nicht.',
    successText: 'Matt gesetzt!',
  })
}
