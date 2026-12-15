import { useCallback, useEffect, useMemo, useState } from 'react'
import type { FormEvent } from 'react'
import {
  ArrowLeft,
  Bot,
  Clock3,
  Gamepad2,
  Play,
  RotateCcw,
  Search,
  Swords,
  Trophy,
  Users,
} from 'lucide-react'
import { GAMES } from '../../games.ts'
import { getEngine } from '../engine/index.ts'
import type { Difficulty, GameAction, GameStateBase, GameView, GameViewOption } from '../engine/types.ts'
import type { StudioApi } from '../hooks/useStudio'
import { errorMessage } from '../lib/api'
import type { GameCategory, Match } from '../types.ts'

const HUMAN_ID = 'local-human'
const BOT_ID = 'local-bot'
const PLAYER_STORAGE_KEY = 'twitch-studio-player'
const LOCAL_HISTORY_KEY = 'twitch-studio-local-history'

const CATEGORY_LABELS: Record<GameCategory | 'all', string> = {
  all: 'Alle',
  board: 'Brettspiel',
  action: 'Action',
  memory: 'Gedächtnis',
  reflex: 'Reflexe',
  strategy: 'Strategie',
}

interface StoredPlayer {
  id: string
  name: string
}

interface LocalHistoryEntry {
  id: string
  gameId: string
  gameName: string
  result: 'Sieg' | 'Niederlage' | 'Unentschieden'
  detail: string
  at: number
}

function readStoredPlayer(): StoredPlayer | null {
  try {
    const raw = localStorage.getItem(PLAYER_STORAGE_KEY)
    if (!raw) return null
    const parsed = JSON.parse(raw) as { id?: unknown; name?: unknown }
    if (typeof parsed.id !== 'string') return null
    return { id: parsed.id, name: typeof parsed.name === 'string' ? parsed.name : 'Spieler' }
  } catch {
    return null
  }
}

function loadLocalHistory(): LocalHistoryEntry[] {
  try {
    const raw = localStorage.getItem(LOCAL_HISTORY_KEY)
    if (!raw) return []
    const parsed = JSON.parse(raw) as unknown
    if (!Array.isArray(parsed)) return []
    return parsed.filter(
      (entry): entry is LocalHistoryEntry =>
        Boolean(entry) &&
        typeof entry === 'object' &&
        'gameName' in entry &&
        'result' in entry &&
        'at' in entry,
    )
  } catch {
    return []
  }
}

function replayActionCount(replay: unknown): number {
  if (!replay || typeof replay !== 'object' || !('actions' in replay)) return 0
  const actions = (replay as { actions?: unknown }).actions
  return Array.isArray(actions) ? actions.length : 0
}

function gameNameForId(gameId: string): string {
  return GAMES.find((game) => game.id === gameId)?.name ?? gameId
}

function formatTime(timestamp: number): string {
  return new Date(timestamp).toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' })
}

function InputControls({
  view,
  disabled,
  onSubmit,
}: {
  view: GameView
  disabled: boolean
  onSubmit: (action: GameAction) => void
}) {
  const [value, setValue] = useState('')
  const handleSubmit = (event: FormEvent) => {
    event.preventDefault()
    if (disabled || !value.trim()) return
    onSubmit({ type: 'input', value: value.trim() })
    setValue('')
  }
  return (
    <form className="play-input-form" onSubmit={handleSubmit}>
      <input
        type="text"
        value={value}
        onChange={(event) => setValue(event.target.value)}
        placeholder={view.inputPlaceholder ?? 'Antwort eingeben…'}
        disabled={disabled}
        aria-label="Antwort eingeben"
        autoComplete="off"
        autoFocus
      />
      <button type="submit" className="btn btn-primary" disabled={disabled || !value.trim()}>
        Absenden
      </button>
    </form>
  )
}

function OptionButtons({
  options,
  disabled,
  onAction,
}: {
  options: GameViewOption[]
  disabled: boolean
  onAction: (action: GameAction) => void
}) {
  return (
    <div className="play-options">
      {options.map((option) => {
        const action = option.action ?? { type: 'choose', id: option.id }
        return (
          <button
            key={option.id}
            type="button"
            className={`play-option tone-${option.tone ?? 'default'}`}
            disabled={disabled || option.disabled}
            onClick={() => onAction(action)}
          >
            <span className="play-option-label">{option.label}</span>
            {option.sublabel && <span className="play-option-sublabel">{option.sublabel}</span>}
          </button>
        )
      })}
    </div>
  )
}

export function PlayPage({
  studio,
  path,
  navigate,
}: {
  studio: StudioApi
  path: string
  navigate: (to: string) => void
}) {
  const matchId = path.startsWith('/play/') ? decodeURIComponent(path.slice('/play/'.length)) : ''
  const isOnline = Boolean(matchId)
  const [storedPlayer] = useState<StoredPlayer | null>(readStoredPlayer)
  const [selectedGameId, setSelectedGameId] = useState(() => {
    if (matchId) return ''
    if (typeof window === 'undefined') return ''
    const queryGame = new URLSearchParams(window.location.search).get('game')
    return queryGame && GAMES.some((game) => game.id === queryGame) ? queryGame : ''
  })
  const [difficulty, setDifficulty] = useState<Difficulty>('normal')
  const [localState, setLocalState] = useState<GameStateBase | null>(() => {
    if (matchId) return null
    const queryGame =
      typeof window !== 'undefined'
        ? new URLSearchParams(window.location.search).get('game')
        : null
    const engine = queryGame ? getEngine(queryGame) : undefined
    if (!engine) return null
    return engine.createInitialState([HUMAN_ID, BOT_ID], {
      seed: Math.floor(Math.random() * 900_000) + 1,
      difficulty: 'normal',
    })
  })
  const [localError, setLocalError] = useState('')
  const [onlineError, setOnlineError] = useState('')
  const [onlinePlayerOverride, setOnlinePlayerOverride] = useState('')
  const [actionBusy, setActionBusy] = useState(false)
  const [history, setHistory] = useState<LocalHistoryEntry[]>(loadLocalHistory)
  const [chooserCategory, setChooserCategory] = useState<GameCategory | 'all'>('all')
  const [chooserSearch, setChooserSearch] = useState('')

  const match: Match | undefined = useMemo(
    () => (isOnline ? studio.matches.find((entry) => entry.id === matchId) : undefined),
    [isOnline, matchId, studio.matches],
  )

  const gameId = isOnline ? match?.gameId ?? '' : selectedGameId
  const engine = useMemo(() => (gameId ? getEngine(gameId) : undefined), [gameId])
  const gameInfo = useMemo(() => GAMES.find((game) => game.id === gameId), [gameId])

  const storedPlayerInMatch = Boolean(
    storedPlayer && match?.playerIds.includes(storedPlayer.id),
  )
  const onlineViewerId = onlinePlayerOverride && match?.playerIds.includes(onlinePlayerOverride)
    ? onlinePlayerOverride
    : storedPlayerInMatch && storedPlayer
      ? storedPlayer.id
      : match?.playerIds[0] ?? ''
  const viewerId = isOnline ? onlineViewerId : HUMAN_ID
  const activeState: GameStateBase | null = isOnline ? match?.gameState ?? null : localState
  const view = engine && activeState ? engine.getView(activeState, viewerId) : null

  const playerNames = useMemo(() => {
    const names: Record<string, string> = {}
    if (isOnline && match) {
      for (const id of match.playerIds) {
        names[id] = studio.players.find((entry) => entry.id === id)?.name ?? 'Spieler'
      }
    } else if (activeState) {
      names[HUMAN_ID] = 'Du'
      names[BOT_ID] = 'Bot'
    }
    return names
  }, [activeState, isOnline, match, studio.players])

  const playerLabel = useCallback(
    (id: string) => playerNames[id] ?? (id === HUMAN_ID ? 'Du' : id === BOT_ID ? 'Bot' : 'Spieler'),
    [playerNames],
  )

  const commitLocalState = useCallback((next: GameStateBase) => {
    setLocalState(next)
    if (next.status !== 'finished') return
    const entry: LocalHistoryEntry = {
      id: `${next.gameId}-${Date.now()}`,
      gameId: next.gameId,
      gameName: gameNameForId(next.gameId),
      result: next.draw ? 'Unentschieden' : next.winnerId === HUMAN_ID ? 'Sieg' : 'Niederlage',
      detail: next.message || (next.draw ? 'Unentschieden' : next.winnerId === HUMAN_ID ? 'Gewonnen' : 'Verloren'),
      at: Date.now(),
    }
    setHistory((previous) => {
      const updated = [entry, ...previous].slice(0, 8)
      try {
        localStorage.setItem(LOCAL_HISTORY_KEY, JSON.stringify(updated))
      } catch {
        // storage may be unavailable
      }
      return updated
    })
  }, [])

  const startLocalGame = useCallback(
    (nextGameId: string, nextDifficulty: Difficulty = difficulty) => {
      const nextEngine = getEngine(nextGameId)
      if (!nextEngine) return
      const nextState = nextEngine.createInitialState([HUMAN_ID, BOT_ID], {
        seed: Math.floor(Math.random() * 900_000) + 1,
        difficulty: nextDifficulty,
      })
      setSelectedGameId(nextGameId)
      setLocalState(nextState)
      setLocalError('')
      setActionBusy(false)
      if (typeof window !== 'undefined' && window.location.pathname === '/play') {
        window.history.replaceState({}, '', `/play?game=${nextGameId}`)
      }
    },
    [difficulty],
  )

  const handleDifficultyChange = (nextDifficulty: Difficulty) => {
    setDifficulty(nextDifficulty)
    if (selectedGameId) startLocalGame(selectedGameId, nextDifficulty)
  }

  const resetLocalGame = () => {
    if (selectedGameId) startLocalGame(selectedGameId, difficulty)
  }

  const backToChooser = () => {
    setSelectedGameId('')
    setLocalState(null)
    setLocalError('')
    if (typeof window !== 'undefined' && window.location.pathname === '/play') {
      window.history.replaceState({}, '', '/play')
    }
  }

  const isMyTurn = Boolean(
    activeState && activeState.status === 'playing' && activeState.currentPlayerId === viewerId,
  )
  const canInteract = isMyTurn && !actionBusy

  const submitAction = async (action: GameAction) => {
    if (isOnline) {
      if (!match || !viewerId) return
      setOnlineError('')
      setActionBusy(true)
      try {
        await studio.applyMatchAction(match.id, viewerId, action)
      } catch (error) {
        setOnlineError(errorMessage(error))
      } finally {
        setActionBusy(false)
      }
      return
    }
    if (!engine || !localState) return
    if (localState.status !== 'playing') return
    if (localState.currentPlayerId !== HUMAN_ID) {
      setLocalError('Der Bot ist am Zug – bitte kurz warten.')
      return
    }
    const outcome = engine.applyAction(localState, HUMAN_ID, action)
    if (outcome.error) {
      setLocalError(outcome.error)
      return
    }
    setLocalError('')
    commitLocalState(outcome.state)
  }

  useEffect(() => {
    if (isOnline || !engine || !localState) return
    if (localState.status !== 'playing' || localState.currentPlayerId !== BOT_ID) return
    const timer = window.setTimeout(() => {
      const action = engine.botMove(localState, BOT_ID)
      if (!action) {
        setLocalError('Der Bot konnte keinen Zug finden.')
        return
      }
      const outcome = engine.applyAction(localState, BOT_ID, action)
      if (outcome.error) {
        setLocalError(outcome.error)
        return
      }
      commitLocalState(outcome.state)
    }, 460)
    return () => window.clearTimeout(timer)
  }, [commitLocalState, engine, isOnline, localState])

  const filteredChooserGames = useMemo(() => {
    const query = chooserSearch.trim().toLowerCase()
    return GAMES.filter((game) => {
      if (chooserCategory !== 'all' && game.category !== chooserCategory) return false
      if (!query) return true
      return (
        game.name.toLowerCase().includes(query) ||
        game.description.toLowerCase().includes(query)
      )
    })
  }, [chooserCategory, chooserSearch])

  const backButton = (
    <button type="button" className="btn btn-small" onClick={() => navigate('/lobby')}>
      <ArrowLeft size={14} /> Zur Lobby
    </button>
  )

  if (isOnline && !match) {
    return (
      <div className="page play-page">
        <section className="panel play-stage play-missing">
          <h1>{studio.loading ? 'Match wird geladen…' : 'Match nicht gefunden'}</h1>
          <p className="muted">
            {studio.loading
              ? 'Verbinde mit der Lobby und lade den Spielstand.'
              : 'Dieses Match existiert nicht mehr oder die ID ist ungültig.'}
          </p>
          <div className="button-row">{backButton}</div>
        </section>
      </div>
    )
  }

  if (!isOnline && (!selectedGameId || !engine || !localState)) {
    return (
      <div className="page play-page">
        <section className="panel lobby-hero play-hero">
          <div className="hero-copy">
            <span className="eyebrow">Arcade · 50 Spiele</span>
            <h1>Spiele-Arena</h1>
            <p className="muted">
              Wähle ein Spiel und tritt sofort lokal gegen den Bot an – oder starte ein Online-Duell
              über die Lobby. Jedes der 50 Spiele hat eine echte, spielbare Engine.
            </p>
          </div>
          <div className="button-row">{backButton}</div>
        </section>

        <section className="panel play-chooser">
          <div className="panel-header">
            <h2>
              <Gamepad2 size={18} /> Spiel auswählen
            </h2>
            <span className="badge">{filteredChooserGames.length} / {GAMES.length}</span>
          </div>
          <div className="game-filters">
            <div className="category-tabs" role="tablist" aria-label="Spielkategorien">
              {(Object.keys(CATEGORY_LABELS) as Array<GameCategory | 'all'>).map((key) => (
                <button
                  key={key}
                  type="button"
                  role="tab"
                  aria-selected={chooserCategory === key}
                  className={`tab ${chooserCategory === key ? 'is-active' : ''}`}
                  onClick={() => setChooserCategory(key)}
                >
                  {CATEGORY_LABELS[key]}
                </button>
              ))}
            </div>
            <label className="play-search">
              <Search size={15} />
              <input
                type="search"
                placeholder="Spiel suchen…"
                value={chooserSearch}
                onChange={(event) => setChooserSearch(event.target.value)}
                aria-label="Spiel suchen"
              />
            </label>
          </div>
          <div className="play-chooser-grid">
            {filteredChooserGames.map((game) => (
              <button
                key={game.id}
                type="button"
                className="play-chooser-card"
                onClick={() => startLocalGame(game.id)}
              >
                <span className={`category-badge category-${game.category}`}>
                  {CATEGORY_LABELS[game.category]}
                </span>
                <strong>{game.name}</strong>
                <span className="muted small">{game.description}</span>
                <span className="play-chooser-cta">
                  <Play size={14} /> Gegen Bot spielen
                </span>
              </button>
            ))}
          </div>
        </section>

        {history.length > 0 && (
          <section className="panel play-history-panel">
            <div className="panel-header">
              <h2>
                <Clock3 size={18} /> Lokale Historie
              </h2>
            </div>
            <div className="play-history-list">
              {history.map((entry) => (
                <div key={entry.id} className="play-history-item">
                  <span>
                    <strong>{entry.gameName}</strong>
                    <span className="muted small"> · {formatTime(entry.at)}</span>
                  </span>
                  <span
                    className={
                      entry.result === 'Sieg'
                        ? 'win'
                        : entry.result === 'Niederlage'
                          ? 'loss'
                          : 'muted'
                    }
                  >
                    {entry.result}
                  </span>
                </div>
              ))}
            </div>
          </section>
        )}
      </div>
    )
  }

  const result = activeState && engine ? engine.getResult(activeState) : null
  const statusLabel = view?.status ?? (activeState ? 'Spielstand wird geladen…' : 'Warte auf Spielstand…')
  const currentPlayerId = activeState?.currentPlayerId ?? ''
  const winnerName =
    result?.winnerId
      ? playerLabel(result.winnerId)
      : activeState?.winnerId
        ? playerLabel(activeState.winnerId)
        : ''

  return (
    <div className="page play-page">
      <section className="panel play-hero">
        <div className="hero-copy">
          <span className="eyebrow">
            {isOnline ? 'Online-Match' : 'Lokales Duell gegen Bot'} · {gameInfo?.id ?? gameId}
          </span>
          <h1>{gameInfo?.name ?? gameNameForId(gameId)}</h1>
          <p className="muted">{gameInfo?.description ?? 'Spiel wird geladen.'}</p>
        </div>
        <div className="play-hero-actions">
          {isOnline ? (
            <>
              {backButton}
              <button type="button" className="btn btn-small" onClick={() => navigate('/lobby')}>
                <Users size={14} /> Lobby
              </button>
            </>
          ) : (
            <>
              <button type="button" className="btn btn-small" onClick={backToChooser}>
                <ArrowLeft size={14} /> Spieleauswahl
              </button>
              <button type="button" className="btn btn-small" onClick={() => navigate('/lobby')}>
                <Users size={14} /> Lobby
              </button>
            </>
          )}
        </div>
      </section>

      <div className="play-layout">
        <section className="panel play-stage">
          {isOnline && match && (
            <div className="play-online-bar">
              <div>
                <span className="eyebrow">
                  <Swords size={13} /> {match.format} · {match.status === 'finished' ? 'Beendet' : 'Live'}
                </span>
                <strong className="play-online-title">
                  {playerLabel(match.playerIds[0])} vs. {playerLabel(match.playerIds[1])}
                </strong>
              </div>
              <label className="field play-identity-select">
                <span>Aktive Perspektive</span>
                <select
                  value={onlineViewerId}
                  onChange={(event) => setOnlinePlayerOverride(event.target.value)}
                  aria-label="Spielerperspektive wählen"
                >
                  {match.playerIds.map((id) => (
                    <option key={id} value={id}>
                      {playerLabel(id)}
                      {storedPlayer?.id === id ? ' (Du)' : ''}
                    </option>
                  ))}
                </select>
              </label>
            </div>
          )}

          {isOnline && match && !storedPlayerInMatch && onlinePlayerOverride === '' && (
            <p className="play-notice">
              Du bist in diesem Match nicht als Lobby-Spieler angemeldet. Wähle oben aus, als
              welcher Spieler du spielen möchtest – der Server prüft jeden Zug.
            </p>
          )}

          <div className="play-turn-row">
            {activeState?.playerIds.map((id) => (
              <div
                key={id}
                className={`play-player-chip ${id === currentPlayerId && activeState.status === 'playing' ? 'is-active' : ''}`}
              >
                <span className="play-player-avatar">
                  {id === BOT_ID ? <Bot size={16} /> : playerLabel(id).slice(0, 1).toUpperCase()}
                </span>
                <div>
                  <strong>{playerLabel(id)}</strong>
                  <span className="muted small">
                    {id === currentPlayerId && activeState.status === 'playing'
                      ? 'Am Zug'
                      : activeState.status === 'finished'
                        ? 'Endstand'
                        : 'Wartet'}
                  </span>
                </div>
              </div>
            ))}
            <div className="play-turn-status">
              <span className="muted small">Status</span>
              <strong>{statusLabel}</strong>
            </div>
          </div>

          {view?.prompt && (
            <div className="play-prompt">
              <p>{view.prompt}</p>
              {view.hint && <span className="muted small">{view.hint}</span>}
            </div>
          )}

          {view?.progress && (
            <div className="play-progress" aria-label="Fortschritt">
              <div
                className="play-progress-bar"
                style={{
                  width: `${Math.min(100, Math.round((view.progress.current / Math.max(1, view.progress.total)) * 100))}%`,
                }}
              />
              <span className="muted small">
                {view.progress.current} / {view.progress.total}
              </span>
            </div>
          )}

          {localError && (
            <p className="form-error play-message" role="alert">
              {localError}
            </p>
          )}
          {onlineError && (
            <p className="form-error play-message" role="alert">
              {onlineError}
            </p>
          )}

          {activeState?.status === 'finished' && result && (
            <div className="play-result-banner">
              <div className="play-result-icon">
                <Trophy size={22} />
              </div>
              <div>
                <h3>
                  {result.draw || activeState.draw
                    ? 'Unentschieden!'
                    : result.winnerId === viewerId
                      ? 'Sieg!'
                      : result.winnerId
                        ? `${winnerName} gewinnt!`
                        : 'Spiel beendet!'}
                </h3>
                <p className="muted small">
                  {result.reason || activeState.message || 'Das Duell ist abgeschlossen.'}
                  {isOnline && match ? ` · ${replayActionCount(match.replay)} Züge gespeichert` : ''}
                </p>
              </div>
              <div className="button-row">
                {isOnline ? (
                  <button type="button" className="btn btn-small" onClick={() => navigate('/lobby')}>
                    Zur Lobby
                  </button>
                ) : (
                  <>
                    <button type="button" className="btn btn-small btn-primary" onClick={resetLocalGame}>
                      <RotateCcw size={14} /> Nochmal
                    </button>
                    <button type="button" className="btn btn-small" onClick={backToChooser}>
                      Anderes Spiel
                    </button>
                  </>
                )}
              </div>
            </div>
          )}

          <div className="play-board-wrap">
            {!engine && gameInfo && (
              <p className="play-notice">Für dieses Spiel ist keine Engine verfügbar.</p>
            )}
            {!activeState && isOnline && (
              <p className="play-notice">
                Dieses Match hat noch keinen Spielstand. Starte ein neues Match über die Lobby.
              </p>
            )}
            {view && activeState && engine && (
              <>
                {view.kind === 'grid' && view.cells && (
                  <div
                    className={`game-board ${view.aspect === 'wide' ? 'is-wide' : ''}`}
                    style={{
                      gridTemplateColumns: `repeat(${view.columns ?? 4}, minmax(0, 1fr))`,
                    }}
                  >
                    {view.cells.map((cell) => {
                      const longLabel = Boolean(cell.label && cell.label.length > 3)
                      return (
                        <button
                          key={cell.id}
                          type="button"
                          className={`game-cell tone-${cell.tone ?? 'default'} ${cell.selected ? 'is-selected' : ''} ${cell.highlight ? 'is-highlight' : ''} ${longLabel ? 'is-text' : ''}`}
                          disabled={cell.disabled || !canInteract}
                          onClick={() => submitAction({ type: 'cell', id: cell.id })}
                        >
                          <span>{cell.label}</span>
                          {cell.sublabel && (
                            <span className="game-cell-sublabel">{cell.sublabel}</span>
                          )}
                        </button>
                      )
                    })}
                  </div>
                )}

                {view.kind === 'choice' && view.options && (
                  <OptionButtons
                    options={view.options}
                    disabled={!canInteract}
                    onAction={submitAction}
                  />
                )}

                {view.kind === 'input' && (
                  <InputControls
                    key={`${activeState.turn}-${view.prompt}`}
                    view={view}
                    disabled={!canInteract}
                    onSubmit={submitAction}
                  />
                )}

                {view.kind !== 'choice' && view.options && view.options.length > 0 && (
                  <OptionButtons
                    options={view.options}
                    disabled={!canInteract}
                    onAction={submitAction}
                  />
                )}
              </>
            )}
          </div>

          {!isOnline && (
            <div className="play-controls">
              <label className="field play-difficulty">
                <span>Bot-Stärke</span>
                <select
                  value={difficulty}
                  onChange={(event) => handleDifficultyChange(event.target.value as Difficulty)}
                  aria-label="Bot-Stärke"
                >
                  <option value="easy">Leicht</option>
                  <option value="normal">Normal</option>
                  <option value="hard">Schwer</option>
                </select>
              </label>
              <button
                type="button"
                className="btn btn-small"
                onClick={resetLocalGame}
                disabled={!selectedGameId}
              >
                <RotateCcw size={14} /> Neustart
              </button>
            </div>
          )}
        </section>

        <aside className="play-side">
          <section className="panel">
            <div className="panel-header">
              <h2>
                <Trophy size={18} /> Spielstand
              </h2>
            </div>
            <div className="play-stats-grid">
              {(view?.stats ?? []).map((stat) => (
                <div key={stat.label} className="play-stat">
                  <span className="muted small">{stat.label}</span>
                  <strong>{stat.value}</strong>
                </div>
              ))}
              {(!view || !view.stats || view.stats.length === 0) && (
                <p className="muted small">Noch keine Statistiken.</p>
              )}
            </div>
            {isOnline && match && (
              <p className="muted small play-online-replay">
                Serverseitiger Spielstand · {replayActionCount(match.replay)} Züge im Replay
              </p>
            )}
          </section>

          <section className="panel">
            <div className="panel-header">
              <h2>
                <Play size={18} /> Regeln
              </h2>
            </div>
            <ul className="play-rules">
              {(engine?.rules ?? (gameInfo ? [gameInfo.description] : [])).map((rule) => (
                <li key={rule}>{rule}</li>
              ))}
            </ul>
          </section>

          {!isOnline && history.length > 0 && (
            <section className="panel">
              <div className="panel-header">
                <h2>
                  <Clock3 size={18} /> Letzte Spiele
                </h2>
              </div>
              <div className="play-history-list">
                {history.slice(0, 5).map((entry) => (
                  <div key={entry.id} className="play-history-item">
                    <span>
                      <strong>{entry.gameName}</strong>
                      <span className="muted small"> · {formatTime(entry.at)}</span>
                    </span>
                    <span
                      className={
                        entry.result === 'Sieg'
                          ? 'win'
                          : entry.result === 'Niederlage'
                            ? 'loss'
                            : 'muted'
                      }
                    >
                      {entry.result}
                    </span>
                  </div>
                ))}
              </div>
            </section>
          )}
        </aside>
      </div>
    </div>
  )
}
