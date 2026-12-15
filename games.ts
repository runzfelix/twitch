export type GameCategory = 'board' | 'action' | 'memory' | 'reflex' | 'strategy'

export type GameDefinition = {
  id: string
  name: string
  category: GameCategory
  description: string
  minPlayers: number
  maxPlayers: number
}

const names: Array<[string, GameCategory, string]> = [
  ['Tic Tac Toe', 'board', 'Klassisches 3x3-Duell mit schnellen Runden.'],
  ['Vier Gewinnt', 'board', 'Steine fallen lassen und vier in eine Reihe bringen.'],
  ['Schach Blitz', 'board', 'Schach mit kurzer Bedenkzeit für schnelle Partien.'],
  ['Dame', 'board', 'Diagonal ziehen, springen und den Gegner blockieren.'],
  ['Reversi', 'board', 'Scheiben umdrehen und am Ende die Mehrheit halten.'],
  ['Backgammon', 'board', 'Würfelglück und taktisches Ziehen auf dem Brett.'],
  ['Mühle', 'board', 'Drei Steine in eine Reihe bringen und Gegner schlagen.'],
  ['Go 9x9', 'board', 'Territorium auf dem kleinen Brett erobern.'],
  ['Checkers', 'board', 'Dame-Variante mit Springzwang.'],
  ['Connect Five', 'board', 'Fünf Steine in beliebiger Richtung verbinden.'],
  ['Asteroids', 'action', 'Raumschiff steuern und Asteroiden zerstören.'],
  ['Pong Duel', 'action', 'Zwei Schläger, ein Ball, schnelle Reflexe.'],
  ['Snake', 'action', 'Wachsen lassen, ohne die Wand oder sich selbst zu treffen.'],
  ['Breakout', 'action', 'Ball mit dem Schläger führen und alle Steine abräumen.'],
  ['Space Invaders', 'action', 'Reihen aus Alien-Wellen abwehren.'],
  ['Flappy Dash', 'action', 'Durch Lücken fliegen und Kollisionen vermeiden.'],
  ['Brick Blaster', 'action', 'Farbige Blöcke mit präzisen Schüssen zerstören.'],
  ['Racer 2D', 'action', 'Auf der Top-Down-Strecke Gegner überholen.'],
  ['Tank Arena', 'action', 'Panzer steuern und Schüsse ausweichen.'],
  ['Laser Maze', 'action', 'Spiegeln ausweichen und Ziele treffen.'],
  ['Memory Match', 'memory', 'Paare finden und das Gedächtnis trainieren.'],
  ['Simon Says', 'memory', 'Farbfolgen merken und korrekt wiederholen.'],
  ['Card Recall', 'memory', 'Kartenpositionen merken und Paare aufdecken.'],
  ['Number Grid', 'memory', 'Zahlen in aufsteigender Reihenfolge finden.'],
  ['Pattern Path', 'memory', 'Bewegungsmuster erkennen und fortsetzen.'],
  ['Emoji Pairs', 'memory', 'Gleiche Symbole in möglichst wenigen Zügen finden.'],
  ['Sequence Echo', 'memory', 'Töne und Positionen in der richtigen Folge wiedergeben.'],
  ['Tile Flip', 'memory', 'Verdeckte Kacheln mit gleichem Muster matchen.'],
  ['Word Memory', 'memory', 'Wörter kurzfristig merken und wiedererkennen.'],
  ['Color Count', 'memory', 'Farbmengen schätzen und genau treffen.'],
  ['Reaction Tap', 'reflex', 'So schnell wie möglich auf das Signal tippen.'],
  ['Whack A Mole', 'reflex', 'Maulwürfe treffen, bevor sie verschwinden.'],
  ['Quick Draw', 'reflex', 'Nach dem Startsignal schneller ziehen als der Gegner.'],
  ['Target Rush', 'reflex', 'Ziele in schneller Folge anklicken.'],
  ['Color Reflex', 'reflex', 'Nur das passende Farbwort auswählen.'],
  ['Go No Go', 'reflex', 'Nur auf grüne Signale reagieren.'],
  ['Aim Trainer', 'reflex', 'Präzise und schnell auf erscheinende Punkte zielen.'],
  ['Typing Sprint', 'reflex', 'Wörter fehlerfrei und schnell tippen.'],
  ['Balance Beam', 'reflex', 'Balance halten und Störungen ausgleichen.'],
  ['Catch The Light', 'reflex', 'Bewegtes Licht mit dem Cursor einfangen.'],
  ['Tower Defense', 'strategy', 'Türme platzieren und Wellen abwehren.'],
  ['Schach Taktik', 'strategy', 'Taktische Schachaufgaben gegen die Zeit lösen.'],
  ['Colony Build', 'strategy', 'Ressourcen sammeln und eine Siedlung ausbauen.'],
  ['Island Control', 'strategy', 'Inseln erobern und Versorgung sichern.'],
  ['Mine Sweeper', 'strategy', 'Minen logisch markieren, ohne zu detonieren.'],
  ['Sudoku Duell', 'strategy', 'Zahlenrätsel schneller lösen als der Gegner.'],
  ['Chess Puzzle', 'strategy', 'Matt-in-N-Züge Aufgaben finden.'],
  ['Resource Race', 'strategy', 'Produktion optimieren und Ziele zuerst erreichen.'],
  ['Dungeon Tactics', 'strategy', 'Rundenbasiert Einheiten über das Feld führen.'],
  ['Fleet Command', 'strategy', 'Schiffe platzieren und gegnerische Flotte treffen.'],
]

export const GAMES: GameDefinition[] = names.map(([name, category, description], index) => ({
  id: `game-${index + 1}`,
  name,
  category,
  description,
  minPlayers: 1,
  maxPlayers: 2,
}))

export function findGame(id: string): GameDefinition | undefined {
  return GAMES.find((game) => game.id === id)
}
