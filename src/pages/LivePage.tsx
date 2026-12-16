import { useEffect, useMemo, useState } from 'react'
import type { CSSProperties } from 'react'
import { io } from 'socket.io-client'
import type { Socket } from 'socket.io-client'
import { API_BASE, SOCKET_URL, api, errorMessage } from '../lib/api'
import type { ArenaSnapshot, GameCategory } from '../types'
import { getShowTheme } from '../show/themes'
import { ShowVisualizer } from '../components/ShowVisualizer'

const CATEGORY_LABELS: Record<GameCategory, string> = {
  board: 'Brettspiel',
  action: 'Action',
  memory: 'Gedächtnis',
  reflex: 'Reflexe',
  strategy: 'Strategie',
}

function ArenaBoard({ snapshot }: { snapshot: ArenaSnapshot }) {
  const view = snapshot.view
  const columns = view.columns ?? 4
  const rows = view.cells?.length ? Math.max(1, Math.ceil(view.cells.length / columns)) : 3
  const boardStyle = {
    gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))`,
    aspectRatio: `${columns} / ${rows}`,
    '--arena-ratio': String((columns / rows) * 0.97),
  } as CSSProperties
  return (
    <div className="arena-board-wrap">
      {view.kind === 'grid' && view.cells && (
        <div
          className={`arena-grid ${view.aspect === 'wide' ? 'is-wide' : ''}`}
          style={boardStyle}
        >
          {view.cells.map((cell) => {
            const label = cell.hidden ? '?' : cell.label ?? ''
            const longLabel = label.length > 3
            return (
              <div
                key={cell.id}
                className={`arena-cell tone-${cell.tone ?? 'default'} ${
                  cell.selected ? 'is-selected' : ''
                } ${cell.highlight ? 'is-highlight' : ''} ${longLabel ? 'is-text' : ''}`}
              >
                <span>{label}</span>
                {cell.sublabel && <span className="arena-cell-sublabel">{cell.sublabel}</span>}
              </div>
            )
          })}
        </div>
      )}

      {view.kind === 'choice' && view.options && (
        <div className="arena-options">
          {view.options.map((option) => (
            <div
              key={option.id}
              className={`arena-option tone-${option.tone ?? 'default'} ${
                option.disabled ? 'is-dimmed' : ''
              }`}
            >
              <span className="arena-option-label">{option.label}</span>
              {option.sublabel && <span className="arena-option-sub">{option.sublabel}</span>}
            </div>
          ))}
        </div>
      )}

      {view.kind === 'input' && (
        <div className="arena-input-stage">
          <span className="arena-input-icon" aria-hidden="true">
            ⌨
          </span>
          <p>{view.prompt ?? 'Antwort eingeben'}</p>
          <span className="arena-input-hint">Bot tippt die Lösung…</span>
        </div>
      )}

      {view.kind !== 'choice' && view.options && view.options.length > 0 && (
        <div className="arena-options">
          {view.options.map((option) => (
            <div
              key={option.id}
              className={`arena-option tone-${option.tone ?? 'default'} ${
                option.disabled ? 'is-dimmed' : ''
              }`}
            >
              <span className="arena-option-label">{option.label}</span>
              {option.sublabel && <span className="arena-option-sub">{option.sublabel}</span>}
            </div>
          ))}
        </div>
      )}
    </div>
  )
}

export function LivePage() {
  const [snapshot, setSnapshot] = useState<ArenaSnapshot | null>(null)
  const [connected, setConnected] = useState(false)
  const [loadError, setLoadError] = useState('')

  useEffect(() => {
    let active = true
    let socket: Socket | null = null

    const load = async () => {
      try {
        const next = await api.getArena()
        if (!active) return
        setSnapshot(next)
        setLoadError('')
      } catch (error) {
        if (active) setLoadError(errorMessage(error))
      }
    }

    socket = io(SOCKET_URL, {
      transports: ['websocket', 'polling'],
      reconnection: true,
      reconnectionAttempts: Infinity,
      reconnectionDelay: 500,
      reconnectionDelayMax: 4000,
      randomizationFactor: 0.3,
    })
    socket.on('connect', () => {
      if (!active) return
      setConnected(true)
      setLoadError('')
      void load()
    })
    socket.on('disconnect', () => {
      if (active) setConnected(false)
    })
    socket.on('connect_error', () => {
      if (active) setConnected(false)
    })
    socket.on('arena:update', (next: ArenaSnapshot) => {
      if (!active) return
      setSnapshot(next)
    })
    void load()
    const poll = window.setInterval(() => {
      if (!socket?.connected) void load()
    }, 5000)

    return () => {
      active = false
      window.clearInterval(poll)
      socket?.removeAllListeners()
      socket?.disconnect()
      socket = null
    }
  }, [])

  const theme = useMemo(() => getShowTheme(snapshot?.gameId), [snapshot?.gameId])

  const energy = snapshot
    ? snapshot.status === 'finished'
      ? 0.28
      : 0.62 + Math.sin(snapshot.turn * 0.8) * 0.12 + Math.min(0.25, snapshot.actionCount * 0.01)
    : 0.5

  if (!snapshot) {
    return (
      <div className="live-page live-loading">
        <div className="live-loading-card">
          <span className="live-pulse" />
          <h1>Arena startet…</h1>
          <p>{loadError || 'Verbinde mit dem Server und lade die Live-Show.'}</p>
          <span className="muted small">API: {API_BASE || 'same origin'}</span>
        </div>
      </div>
    )
  }

  const style = {
    '--live-accent': theme.accent,
    '--live-accent-2': theme.accent2,
    '--live-accent-3': theme.accent3,
    '--live-bg-from': theme.bgFrom,
    '--live-bg-to': theme.bgTo,
  } as CSSProperties

  const viewerName =
    snapshot.players.find((player) => player.id === snapshot.viewerId)?.name ?? 'Bot'
  const leaderboard = [...snapshot.leaderboard].sort(
    (a, b) => b.wins - a.wins || b.draws - a.draws || a.losses - b.losses || a.name.localeCompare(b.name),
  )

  return (
    <div className={`live-page ${connected ? 'is-connected' : 'is-reconnecting'}`} style={style}>
      <ShowVisualizer theme={theme} energy={energy} />

      <div className="live-content">
        <header className="live-header">
          <div className="live-brand">
            <span className="live-pulse" />
            <div>
              <strong>ARENA LIVE</strong>
              <span>Server-autonome 50-Spiele-Show</span>
            </div>
          </div>
          <div className="live-header-meta">
            <span className="live-chip">
              Spiel <strong>{theme.index + 1}</strong> / {snapshot.gameCount}
            </span>
            <span className="live-chip">
              Runde <strong>{snapshot.round}</strong>
            </span>
            <span className="live-chip">
              Zug <strong>{snapshot.actionCount + 1}</strong>
            </span>
            <span className={`live-chip live-connection ${connected ? 'is-ok' : 'is-warn'}`}>
              {connected ? 'LIVE' : 'RECONNECT…'}
            </span>
          </div>
        </header>

        <main className="live-main">
          <section className="live-board-panel">
            <div className="live-game-head">
              <div className="live-game-tags">
                <span className="live-category">{CATEGORY_LABELS[snapshot.gameCategory]}</span>
                <span className="live-scene-tag">{theme.sceneName}</span>
              </div>
              <h1>{snapshot.gameName}</h1>
            </div>

            {snapshot.view.prompt && (
              <p className="live-prompt">{snapshot.view.prompt}</p>
            )}

            <div className="live-board-area">
              <ArenaBoard snapshot={snapshot} />
            </div>

            {snapshot.view.progress && (
              <div className="live-progress">
                <div className="live-progress-track">
                  <div
                    className="live-progress-fill"
                    style={{
                      width: `${Math.min(
                        100,
                        Math.round(
                          (snapshot.view.progress.current /
                            Math.max(1, snapshot.view.progress.total)) *
                            100,
                        ),
                      )}%`,
                    }}
                  />
                </div>
                <span>
                  {snapshot.view.progress.current} / {snapshot.view.progress.total}
                </span>
              </div>
            )}

            <div className="live-board-footer">
              <div className="live-stats">
                {(snapshot.view.stats ?? []).slice(0, 4).map((stat) => (
                  <div key={stat.label} className="live-stat">
                    <span>{stat.label}</span>
                    <strong>{stat.value}</strong>
                  </div>
                ))}
              </div>
              <div className="live-status-line">
                <span className="live-dot" />
                <span>{snapshot.view.status}</span>
              </div>
            </div>
          </section>

          <aside className="live-side">
            <section className="live-card live-duel-card">
              <div className="live-card-title">Live-Duell</div>
              <div className="live-duel-players">
                {snapshot.players.map((player) => (
                  <div
                    key={player.id}
                    className={`live-duel-player ${
                      snapshot.status === 'playing' && snapshot.viewerId === player.id
                        ? 'is-active'
                        : ''
                    }`}
                  >
                    <span className="live-avatar">{player.name.slice(0, 1)}</span>
                    <div>
                      <strong>{player.name}</strong>
                      <span>
                        {snapshot.status === 'finished'
                          ? snapshot.winnerId === player.id
                            ? 'Sieger'
                            : snapshot.draw
                              ? 'Unentschieden'
                              : 'Zweiter'
                          : viewerName === player.name
                            ? 'am Zug'
                            : 'wartet'}
                      </span>
                    </div>
                  </div>
                ))}
              </div>
              {snapshot.status === 'finished' && (
                <div className="live-result-banner">
                  <strong>{snapshot.draw ? 'Unentschieden' : `${snapshot.winnerName} gewinnt`}</strong>
                  <span>{snapshot.resultText}</span>
                </div>
              )}
              {snapshot.status === 'playing' && snapshot.lastAction && (
                <div className="live-last-action">
                  Letzter Zug: <strong>{viewerName}</strong> · {snapshot.lastAction.action.type}
                </div>
              )}
            </section>

            <section className="live-card live-music-card">
              <div className="live-card-title">Musik-Queue · !sr</div>
              {snapshot.music?.playing ? (
                <div className="live-music-playing">
                  <strong>{snapshot.music.playing.title}</strong>
                  <span>angefragt von {snapshot.music.playing.requestedBy}</span>
                </div>
              ) : (
                <p className="live-empty">Noch kein Song in der Queue.</p>
              )}
              {snapshot.music && snapshot.music.upcoming.length > 0 && (
                <div className="live-music-upcoming">
                  {snapshot.music.upcoming.slice(0, 3).map((song, index) => (
                    <span key={song.id}>
                      {index + 1}. {song.title}
                    </span>
                  ))}
                </div>
              )}
              <div className="live-music-command">!sr &lt;YouTube-Link&gt; im Chat</div>
            </section>

            <section className="live-card">
              <div className="live-card-title">Arena-Legende</div>
              <ol className="live-leaderboard">
                {leaderboard.slice(0, 5).map((entry, index) => (
                  <li key={entry.id}>
                    <span className="live-rank">{index + 1}</span>
                    <span className="live-rank-name">{entry.name}</span>
                    <span className="live-rank-score">
                      {entry.wins}S · {entry.draws}U · {entry.losses}N
                    </span>
                  </li>
                ))}
              </ol>
            </section>

            <section className="live-card live-history-card">
              <div className="live-card-title">Letzte Matches</div>
              {snapshot.history.length === 0 ? (
                <p className="live-empty">Das erste Match läuft gerade.</p>
              ) : (
                <ul className="live-history">
                  {snapshot.history.slice(0, 4).map((entry) => (
                    <li key={entry.matchId}>
                      <span>
                        <strong>{entry.gameName}</strong>
                        <small>Runde {entry.round}</small>
                      </span>
                      <span className="live-history-result">
                        {entry.draw ? 'Remis' : entry.winnerName ?? 'Sieger'}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </section>

            <section className="live-card live-upcoming-card">
              <div className="live-card-title">Als Nächstes</div>
              <div className="live-upcoming">
                {snapshot.upcoming.map((game, index) => (
                  <span key={`${game.gameId}-${index}`}>
                    {index + 1}. {game.gameName}
                  </span>
                ))}
              </div>
            </section>
          </aside>
        </main>

        <footer className="live-footer">
          <span className="live-visualizer-label">
            LIVE VISUALIZER · {theme.sceneName} · Muster: {theme.pattern}
          </span>
          <span className="live-footer-status">
            {loadError
              ? loadError
              : snapshot.enabled
                ? `Autonom · ${snapshot.totalMatches} Matches · ${snapshot.totalTurns} Züge`
                : 'Arena deaktiviert'}
          </span>
        </footer>
      </div>
    </div>
  )
}
