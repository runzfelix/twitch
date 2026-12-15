import { GAMES, findGame } from '../../games.ts'
import type { GameCategory } from '../types.ts'
import { createBackgammonEngine, createChessEngine, createDraughtsEngine, createGoEngine, createMillsEngine, createReversiEngine } from './boardGames.ts'
import {
  balanceBeamQuestion,
  chessPuzzleQuestion,
  chessTacticQuestion,
  colorCountQuestion,
  colorReflexQuestion,
  flappyDashQuestion,
  goNoGoQuestion,
  laserMazeQuestion,
  patternPathQuestion,
  pongDuelQuestion,
  racer2dQuestion,
  snakeQuestion,
  tankArenaQuestion,
  towerDefenseQuestion,
} from './choiceGenerators.ts'
import {
  createChoiceDuelEngine,
  createLineEngine,
  createMemoryPairsEngine,
  createNumberGridEngine,
  createSequenceMemoryEngine,
  makeQuestionFromRng,
} from './gridGames.ts'
import { createGridTargetEngine, createReactionEngine, createTypingEngine } from './reflexGames.ts'
import {
  createBattleshipEngine,
  createCollectorEngine,
  createMineSweeperEngine,
  createSudokuEngine,
  createTerritoryEngine,
} from './strategyGames.ts'
import type { ChoiceQuestion, GameEngine, GameStateBase } from './types.ts'

function meta(id: string): { id: string; name: string; category: GameCategory; description: string } {
  const game = findGame(id)
  if (!game) throw new Error(`Unbekanntes Spiel: ${id}`)
  return { id: game.id, name: game.name, category: game.category, description: game.description }
}

const engines = new Map<string, GameEngine<GameStateBase>>()

function register<S extends GameStateBase>(engine: GameEngine<S>) {
  engines.set(engine.id, engine as unknown as GameEngine<GameStateBase>)
}

function choiceConfig(
  id: string,
  rounds: number,
  builder: (rng: () => number) => ChoiceQuestion,
) {
  const info = meta(id)
  return {
    ...info,
    roundsPerPlayer: rounds,
    rules: [
      info.description,
      'Duell mit abwechselnden Zügen: Löse jede Aufgabe und sammle Punkte.',
      'Pro Aufgabe gibt es genau eine richtige Antwort.',
    ],
    question: (context: { seed: number; turn: number; playerIndex: number }) =>
      makeQuestionFromRng(context, builder),
  }
}

// Board games
register(createLineEngine({
  ...meta('game-1'),
  category: 'board',
  rules: ['Setze abwechselnd X oder O auf ein freies Feld.', 'Drei in einer Reihe (waagerecht, senkrecht oder diagonal) gewinnt.'],
  cols: 3,
  rows: 3,
  winLength: 3,
  gravity: false,
  symbols: ['X', 'O'],
}))
register(createLineEngine({
  ...meta('game-2'),
  category: 'board',
  rules: ['Lass Steine in eine Spalte fallen.', 'Vier eigene Steine in einer Reihe gewinnen.'],
  cols: 7,
  rows: 6,
  winLength: 4,
  gravity: true,
  symbols: ['🔴', '🟡'],
}))
register(createChessEngine({
  ...meta('game-3'),
  rules: [
    'Schach-Blitz mit Standardzügen, aber ohne Rochade und En Passant.',
    'Wer den gegnerischen König schlägt, gewinnt sofort.',
    'Nach 80 Halbzügen entscheidet der Materialwert.',
  ],
}))
register(createDraughtsEngine({
  ...meta('game-4'),
  rules: ['10×10-Damebrett mit 4 Reihen Figuren pro Seite.', 'Schlagen ist Pflicht; Mehrfachsprünge sind möglich.', 'Wer keine Figuren oder Züge mehr hat, verliert.'],
  size: 10,
  rows: 4,
}))
register(createReversiEngine({
  ...meta('game-5'),
  rules: ['Setze Steine so, dass gegnerische Steine eingekreist und umgedreht werden.', 'Kann ein Spieler nicht ziehen, passt er.', 'Am Ende gewinnt die Farbe mit den meisten Steinen.'],
}))
register(createBackgammonEngine({
  ...meta('game-6'),
  rules: ['Backgammon-Race: Bringe deinen Läufer von Feld 0 auf exakt Feld 24.', 'Pro Zug stehen zwei Würfelwerte zur Wahl.', 'Überwirfst du das Ziel, wird der Zug ausgelassen.'],
}))
register(createMillsEngine({
  ...meta('game-7'),
  rules: ['Setze abwechselnd 9 Figuren, danach ziehst du auf verbundene Nachbarfelder.', 'Drei Figuren in einer Linie bilden eine Mühle und entfernen eine gegnerische Figur.', 'Figuren in Mühlen sind geschützt, außer alle gegnerischen Figuren stehen in Mühlen.'],
}))
register(createGoEngine({
  ...meta('game-8'),
  rules: ['Setze Steine auf ein 9×9-Brett; umzingelte gegnerische Gruppen werden gefangen.', 'Selbstmord und Ko sind verboten.', 'Zwei aufeinanderfolgende Pässe beenden die Partie; Steine plus Territorium zählen.'],
}))
register(createDraughtsEngine({
  ...meta('game-9'),
  rules: ['8×8-Checkers mit 3 Reihen Figuren pro Seite.', 'Schlagen ist Pflicht; Mehrfachsprünge sind möglich.', 'Wer keine Figuren oder Züge mehr hat, verliert.'],
  size: 8,
  rows: 3,
}))
register(createLineEngine({
  ...meta('game-10'),
  category: 'board',
  rules: ['Setze abwechselnd Steine auf ein 9×9-Feld.', 'Fünf eigene Steine in beliebiger Richtung verbinden gewinnt.'],
  cols: 9,
  rows: 9,
  winLength: 5,
  gravity: false,
  symbols: ['⚫', '⚪'],
}))

// Action games
register(createGridTargetEngine({
  ...meta('game-11'),
  category: 'action',
  rules: ['Triff das markierte Ziel in deinem Zug.', 'Nach jedem Klick erscheint ein neues Ziel.', 'Nach der festgelegten Rundenzahl gewinnt die höhere Trefferzahl.'],
  rows: 5,
  cols: 4,
  targetSymbol: '☄️',
  backgroundSymbol: '·',
  roundsPerPlayer: 5,
}))
register(createChoiceDuelEngine(choiceConfig('game-12', 6, pongDuelQuestion)))
register(createChoiceDuelEngine(choiceConfig('game-13', 6, snakeQuestion)))
register(createGridTargetEngine({
  ...meta('game-14'),
  category: 'action',
  rules: ['Zerstöre die markierten Steine mit präzisen Klicks.', 'Jeder Zug zählt; verfehlte Klicks bringen keinen Punkt.', 'Meiste Treffer nach allen Runden gewinnt.'],
  rows: 4,
  cols: 5,
  targetSymbol: '🧱',
  backgroundSymbol: '·',
  roundsPerPlayer: 6,
}))
register(createGridTargetEngine({
  ...meta('game-15'),
  category: 'action',
  rules: ['Wehre die Alien-Welle ab, indem du das markierte Alien triffst.', 'Das Ziel wechselt nach jedem Zug.', 'Nach allen Runden gewinnt die höhere Trefferzahl.'],
  rows: 5,
  cols: 3,
  targetSymbol: '👾',
  backgroundSymbol: '·',
  roundsPerPlayer: 5,
}))
register(createChoiceDuelEngine(choiceConfig('game-16', 6, flappyDashQuestion)))
register(createGridTargetEngine({
  ...meta('game-17'),
  category: 'action',
  rules: ['Lass die markierten Blöcke mit gezielten Treffern platzen.', 'Pro Zug gibt es einen Klick; danach wandert das Ziel.', 'Meiste Treffer gewinnt.'],
  rows: 5,
  cols: 4,
  targetSymbol: '🧱',
  backgroundSymbol: '·',
  roundsPerPlayer: 6,
}))
register(createChoiceDuelEngine(choiceConfig('game-18', 5, racer2dQuestion)))
register(createChoiceDuelEngine(choiceConfig('game-19', 6, tankArenaQuestion)))
register(createChoiceDuelEngine(choiceConfig('game-20', 6, laserMazeQuestion)))

// Memory games
register(createMemoryPairsEngine({
  ...meta('game-21'),
  category: 'memory',
  rules: ['Decke pro Zug zwei Karten auf.', 'Ein passendes Paar bringt einen Punkt und noch einen Zug.', 'Am Ende gewinnt, wer die meisten Paare gefunden hat.'],
  cols: 4,
  rows: 4,
  symbols: ['🍎', '🍌', '🍇', '🍓', '🍒', '🍑', '🥝', '🍍'],
}))
register(createSequenceMemoryEngine({
  ...meta('game-22'),
  description: 'Merke dir die Farbfolge und wiederhole sie fehlerfrei.',
  rules: ['Präge dir die angezeigte Sequenz ein.', 'Tippe die Symbole in der richtigen Reihenfolge.', 'Jede richtige Sequenz gibt einen Punkt; danach wird sie länger.'],
  symbols: ['🔴', '🟢', '🔵', '🟡'],
  roundsPerPlayer: 4,
}))
register(createMemoryPairsEngine({
  ...meta('game-23'),
  category: 'memory',
  rules: ['Finde Paare aus gleichen Zahlen.', 'Ein Paar bringt einen Punkt und einen Extra-Zug.', 'Meiste Paare gewinnt.'],
  cols: 4,
  rows: 3,
  symbols: ['1', '2', '3', '4', '5', '6'],
}))
register(createNumberGridEngine({
  ...meta('game-24'),
  rules: ['Finde die Zahlen 1 bis 16 in aufsteigender Reihenfolge.', 'Jeder Klick zählt als Zug, danach ist der Gegner dran.', 'Wer zuerst alle 16 Zahlen findet, gewinnt.'],
}))
register(createChoiceDuelEngine(choiceConfig('game-25', 6, patternPathQuestion)))
register(createMemoryPairsEngine({
  ...meta('game-26'),
  category: 'memory',
  rules: ['Finde gleiche Emoji-Paare.', 'Ein Paar gibt einen Punkt und einen Extra-Zug.', 'Am Ende gewinnt die höhere Paarzahl.'],
  cols: 4,
  rows: 4,
  symbols: ['🐶', '🐱', '🦊', '🐼', '🐸', '🐵', '🦄', '🐙'],
}))
register(createSequenceMemoryEngine({
  ...meta('game-27'),
  description: 'Wiederhole Form- und Farbfolgen in der richtigen Reihenfolge.',
  rules: ['Merke dir die Sequenz aus Formen und Farben.', 'Gib sie korrekt wieder, bevor sie ausgeblendet wird.', 'Richtige Sequenzen bringen Punkte.'],
  symbols: ['🔺', '🔵', '🟩', '⭐'],
  roundsPerPlayer: 4,
}))
register(createMemoryPairsEngine({
  ...meta('game-28'),
  category: 'memory',
  rules: ['Finde Kacheln mit identischem Muster.', 'Jedes Paar bringt einen Punkt und einen Extra-Zug.', 'Meiste Paare gewinnt.'],
  cols: 4,
  rows: 4,
  symbols: ['◆', '●', '▲', '■', '★', '♥', '✦', '☾'],
}))
register(createMemoryPairsEngine({
  ...meta('game-29'),
  category: 'memory',
  rules: ['Merke dir Wortpositionen und finde gleiche Wörter.', 'Jedes Wortpaar bringt einen Punkt und einen Extra-Zug.', 'Am Ende gewinnt die höhere Paarzahl.'],
  cols: 4,
  rows: 4,
  symbols: ['Sonne', 'Mond', 'Stern', 'Wolke', 'Wald', 'Meer', 'Berg', 'Feuer'],
}))
register(createChoiceDuelEngine(choiceConfig('game-30', 6, colorCountQuestion)))

// Reflex games
register(createReactionEngine({
  ...meta('game-31'),
  rules: ['Tippe so schnell wie möglich auf das Signal.', 'Die Reaktionszeit wird pro Runde gemessen.', 'Nach allen Runden gewinnt die niedrigere Durchschnittszeit.'],
  buttonLabel: 'JETZT!',
  roundsPerPlayer: 5,
}))
register(createGridTargetEngine({
  ...meta('game-32'),
  category: 'reflex',
  rules: ['Triff den Maulwurf, bevor er im nächsten Zug woanders auftaucht.', 'Jeder Klick zählt als Versuch.', 'Meiste Treffer nach allen Runden gewinnt.'],
  rows: 3,
  cols: 3,
  targetSymbol: '🐹',
  backgroundSymbol: '🕳️',
  roundsPerPlayer: 8,
}))
register(createReactionEngine({
  ...meta('game-33'),
  rules: ['Warte auf das Startsignal und ziehe dann so schnell du kannst.', 'Die Reaktionszeit entscheidet über den Punkt.', 'Schnellere Durchschnittszeit gewinnt.'],
  buttonLabel: 'ZIEHEN!',
  roundsPerPlayer: 5,
}))
register(createGridTargetEngine({
  ...meta('game-34'),
  category: 'reflex',
  rules: ['Klicke die markierten Ziele in schneller Folge an.', 'Nach jedem Klick verschiebt sich das Ziel.', 'Die meisten Treffer gewinnen.'],
  rows: 4,
  cols: 4,
  targetSymbol: '🎯',
  backgroundSymbol: '·',
  roundsPerPlayer: 7,
}))
register(createChoiceDuelEngine(choiceConfig('game-35', 6, colorReflexQuestion)))
register(createChoiceDuelEngine(choiceConfig('game-36', 6, goNoGoQuestion)))
register(createGridTargetEngine({
  ...meta('game-37'),
  category: 'reflex',
  rules: ['Ziele präzise auf die erscheinenden Punkte.', 'Fehlklicks verbrauchen deinen Zug.', 'Meiste Treffer gewinnt.'],
  rows: 5,
  cols: 5,
  targetSymbol: '✚',
  backgroundSymbol: '·',
  roundsPerPlayer: 8,
}))
register(createTypingEngine({
  ...meta('game-38'),
  rules: ['Tippe das angezeigte Wort fehlerfrei ab.', 'Richtige Antworten und schnelle Zeiten bringen Vorteile.', 'Nach allen Runden gewinnt mehr richtige Wörter, bei Gleichstand die schnellere Zeit.'],
  roundsPerPlayer: 5,
}))
register(createChoiceDuelEngine(choiceConfig('game-39', 6, balanceBeamQuestion)))
register(createGridTargetEngine({
  ...meta('game-40'),
  category: 'reflex',
  rules: ['Fange das markierte Licht mit einem Klick ein.', 'Das Licht springt nach jedem Zug an eine neue Position.', 'Wer nach allen Runden mehr Treffer hat, gewinnt.'],
  rows: 4,
  cols: 4,
  targetSymbol: '💡',
  backgroundSymbol: '·',
  roundsPerPlayer: 8,
}))

// Strategy games
register(createChoiceDuelEngine(choiceConfig('game-41', 6, towerDefenseQuestion)))
register(createChoiceDuelEngine(choiceConfig('game-42', 6, chessTacticQuestion)))
register(createTerritoryEngine({
  ...meta('game-43'),
  rules: ['Starte in einer Ecke und erweitere dein Gebiet orthogonal.', 'Pro Zug wählst du ein freies Feld, das an dein Gebiet angrenzt.', 'Wenn das Feld voll ist, gewinnt das größere Gebiet.'],
  rows: 5,
  cols: 5,
  symbols: ['🟦', '🟥'],
}))
register(createTerritoryEngine({
  ...meta('game-44'),
  rules: ['Erobere Inselfelder, indem du angrenzende Gebiete beanspruchst.', 'Abwechselnd wird ein Feld an das eigene Gebiet angefügt.', 'Mehr kontrollierte Felder gewinnen.'],
  rows: 6,
  cols: 6,
  symbols: ['🟦', '🟥'],
}))
register(createMineSweeperEngine({
  ...meta('game-45'),
  rules: ['Decke abwechselnd Felder auf einem 6×6-Feld mit 6 Minen auf.', 'Triffst du eine Mine, verlierst du sofort.', 'Zahlen zeigen die Minen in den Nachbarfeldern; sichere Felder bringen Punkte.'],
  rows: 6,
  cols: 6,
  mineCount: 6,
}))
register(createSudokuEngine({
  ...meta('game-46'),
  rules: ['Wählt abwechselnd ein leeres Feld und tragt eine Zahl von 1 bis 4 ein.', 'Jede Zahl darf in Zeile, Spalte und 2×2-Block nur einmal vorkommen.', 'Richtige Einträge bringen Punkte; am Ende gewinnt die höhere Punktzahl.'],
}))
register(createChoiceDuelEngine(choiceConfig('game-47', 5, chessPuzzleQuestion)))
register(createCollectorEngine({
  ...meta('game-48'),
  rules: ['Bewege deinen Token pro Zug auf ein orthogonales Nachbarfeld.', 'Sammle Ressourcen auf dem Feld ein – sie verschwinden danach.', 'Nach 8 Zügen pro Spieler gewinnt die höhere Ausbeute.'],
  rows: 5,
  cols: 5,
  roundsPerPlayer: 8,
  playerSymbol: '🚶',
  resourceSymbol: '🪙',
  maxResource: 4,
}))
register(createCollectorEngine({
  ...meta('game-49'),
  rules: ['Führe deinen Helden über das 5×5-Feld und sammle Beute.', 'Nur orthogonale Nachbarfelder sind erreichbar.', 'Nach 9 Zügen pro Spieler gewinnt mehr gesammelte Beute.'],
  rows: 5,
  cols: 5,
  roundsPerPlayer: 9,
  playerSymbol: '🧙',
  resourceSymbol: '💎',
  maxResource: 6,
}))
register(createBattleshipEngine({
  ...meta('game-50'),
  rules: ['Beschiesst abwechselnd Felder im gegnerischen 5×5-Raster.', 'Ein Treffer behält den Zug; ein Fehlschuss wechselt den Spieler.', 'Wer alle gegnerischen Schiffsfelder trifft, gewinnt.'],
  size: 5,
  ships: [3, 2, 2],
}))

export function getEngine(gameId: string): GameEngine<GameStateBase> | undefined {
  return engines.get(gameId)
}

export function getAllEngines(): GameEngine<GameStateBase>[] {
  return [...engines.values()]
}

export function engineIds(): string[] {
  return [...engines.keys()]
}

export { GAMES }
export type { ChoiceQuestion, GameEngine, GameStateBase }
