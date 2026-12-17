import { useEffect, useMemo, useState } from 'react'
import type { CSSProperties, ReactNode } from 'react'
import { io } from 'socket.io-client'
import type { Socket } from 'socket.io-client'
import { API_BASE, SOCKET_URL, api, errorMessage } from '../lib/api'
import type {
  ArenaSnapshot,
  ChatMessage,
  GameCategory,
  Scene,
  SceneElement,
  Song,
  StudioState,
} from '../types'
import { getShowTheme } from '../show/themes'
import { ShowVisualizer } from '../components/ShowVisualizer'
import { Visualizer } from '../components/Visualizer'

const CATEGORY_LABELS: Record<GameCategory, string> = {
  board: 'Brettspiel',
  action: 'Action',
  memory: 'Gedächtnis',
  reflex: 'Reflexe',
  strategy: 'Strategie',
}

const STAGE_W = 1280
const STAGE_H = 720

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

function formatTime(totalSeconds: number): string {
  const safe = Math.max(0, Math.floor(totalSeconds))
  const minutes = Math.floor(safe / 60)
    .toString()
    .padStart(2, '0')
  const seconds = (safe % 60).toString().padStart(2, '0')
  return `${minutes}:${seconds}`
}

function LiveTimer({ seconds }: { seconds: number }) {
  const [remaining, setRemaining] = useState(seconds)
  useEffect(() => {
    const interval = window.setInterval(() => {
      setRemaining((value) => (value > 0 ? value - 1 : 0))
    }, 1000)
    return () => window.clearInterval(interval)
  }, [])
  return <div className="scene-live-timer">{formatTime(remaining)}</div>
}

function toEmbedUrl(raw: string): string | null {
  try {
    const url = new URL(raw)
    if (url.hostname === 'youtu.be') {
      const id = url.pathname.replace(/^\//, '')
      return id ? `https://www.youtube.com/embed/${id}` : null
    }
    const id = url.searchParams.get('v')
    if (id) return `https://www.youtube.com/embed/${id}`
    if (url.pathname.startsWith('/embed/')) return raw
    if (url.hostname === 'www.youtube.com' && url.pathname.startsWith('/live/')) {
      const liveId = url.pathname.split('/')[2]
      if (liveId) return `https://www.youtube.com/embed/${liveId}`
    }
  } catch {
    return null
  }
  return null
}

function browserEmbedUrl(raw: string): string {
  if (!raw) return ''
  try {
    const url = new URL(raw, window.location.origin)
    if (url.pathname === '/live' || url.pathname === '/arena') {
      url.searchParams.set('mode', 'arena')
      return url.toString()
    }
  } catch {
    return raw
  }
  return raw
}

function useStageScale() {
  const [scale, setScale] = useState(1)
  useEffect(() => {
    const update = () => {
      setScale(Math.min(window.innerWidth / STAGE_W, window.innerHeight / STAGE_H))
    }
    update()
    window.addEventListener('resize', update)
    return () => window.removeEventListener('resize', update)
  }, [])
  return Math.max(0.1, scale)
}

function SceneElementContent({
  element,
  snapshot,
  frames,
  chat,
}: {
  element: SceneElement
  snapshot: ArenaSnapshot | null
  frames: Record<string, string>
  chat: ChatMessage[]
}) {
  const settings = element.settings
  if (element.type === 'screen' || element.type === 'camera') {
    const frame = frames[element.id]
    if (frame) {
      return <img className="scene-live-media" src={frame} alt="" draggable={false} />
    }
    return (
      <div className="scene-live-placeholder">
        <strong>{element.type === 'screen' ? 'Bildschirm-Quelle' : 'Kamera-Quelle'}</strong>
        <span>
          {element.type === 'screen'
            ? 'Im Studio „Bildschirm teilen“ starten – der Ausschnitt erscheint hier live.'
            : 'Kamera aktuell nicht freigegeben.'}
        </span>
      </div>
    )
  }
  if (element.type === 'label') {
    return (
      <div
        className="scene-live-label"
        style={{
          color: settings.color ?? '#ffffff',
          fontSize: `${settings.fontSize ?? 48}px`,
        }}
      >
        {settings.text || 'Text'}
      </div>
    )
  }
  if (element.type === 'timer') {
    return <LiveTimer key={settings.seconds ?? 300} seconds={settings.seconds ?? 300} />
  }
  if (element.type === 'chat') {
    const recent = chat.slice(-12)
    return (
      <div className="scene-live-chat">
        <div className="scene-live-chat-head">
          <span className="scene-live-chat-dot" />
          Twitch-Chat
        </div>
        {recent.length === 0 ? (
          <span className="scene-live-chat-empty">Warte auf Chatnachrichten …</span>
        ) : (
          recent.map((message) => (
            <div key={message.id} className="scene-live-chat-line">
              <strong>{message.name}</strong>
              <span>{message.text}</span>
            </div>
          ))
        )}
      </div>
    )
  }
  if (element.type === 'music') {
    const theme = getShowTheme(snapshot?.gameId)
    const playing = snapshot?.music?.playing ?? null
    return (
      <div className="scene-live-music">
        <Visualizer
          preset={settings.preset ?? 'bars'}
          height={Math.max(80, element.h)}
          className="scene-live-visualizer"
        />
        <div className="scene-live-music-label">
          <span>NOW PLAYING</span>
          <strong>{playing ? playing.title : 'Musikwünsche per !sr'}</strong>
          {playing && <small>angefragt von {playing.requestedBy}</small>}
          <small className="scene-live-music-theme">
            {theme.sceneName} · {settings.preset ?? 'bars'}
          </small>
        </div>
      </div>
    )
  }
  if (element.type === 'image') {
    if (!settings.src) {
      return (
        <div className="scene-live-placeholder">
          <strong>Bild-Quelle</strong>
          <span>Keine Bild-URL gesetzt.</span>
        </div>
      )
    }
    return <img className="scene-live-media" src={settings.src} alt={settings.text ?? ''} />
  }
  if (element.type === 'video') {
    const url = settings.url ?? ''
    if (!url) {
      return (
        <div className="scene-live-placeholder">
          <strong>Video-Quelle</strong>
          <span>Keine Video-URL gesetzt.</span>
        </div>
      )
    }
    const embed = toEmbedUrl(url)
    if (embed) {
      return (
        <iframe
          className="scene-live-media"
          src={embed}
          title="Videoquelle"
          allow="autoplay; encrypted-media; picture-in-picture"
          allowFullScreen
        />
      )
    }
    return <video className="scene-live-media" src={url} autoPlay muted loop playsInline />
  }
  if (element.type === 'browser') {
    const raw = settings.url ?? ''
    if (!raw) {
      return (
        <div className="scene-live-placeholder">
          <strong>Browser-Quelle</strong>
          <span>Keine URL gesetzt.</span>
        </div>
      )
    }
    return (
      <iframe
        className="scene-live-media"
        src={browserEmbedUrl(raw)}
        title="Browserquelle"
        sandbox="allow-scripts allow-same-origin allow-forms"
      />
    )
  }
  if (element.type === 'microphone') {
    return (
      <div className="scene-live-placeholder">
        <strong>Mikrofon</strong>
        <span>Mikrofonpegel aus dem Studio.</span>
      </div>
    )
  }
  return null
}

function LiveSceneStage({
  scene,
  snapshot,
  frames,
  chat,
  preview,
}: {
  scene: Scene
  snapshot: ArenaSnapshot | null
  frames: Record<string, string>
  chat: ChatMessage[]
  preview: boolean
}) {
  const scale = useStageScale()
  const theme = getShowTheme(snapshot?.gameId)
  const elements = useMemo(
    () =>
      [...scene.elements]
        .filter((element) => element.visible)
        .sort((a, b) => a.zIndex - b.zIndex),
    [scene.elements],
  )
  return (
    <div
      className="scene-live-shell"
      style={
        {
          '--scene-accent': theme.accent,
          '--scene-accent-2': theme.accent2,
          '--scene-bg-from': theme.bgFrom,
          '--scene-bg-to': theme.bgTo,
        } as CSSProperties
      }
    >
      <div
        className="scene-live-stage"
        style={{
          width: STAGE_W,
          height: STAGE_H,
          transform: `scale(${scale})`,
        }}
      >
        {elements.map((element) => (
          <SceneWrapper key={element.id} element={element}>
            <SceneElementContent element={element} snapshot={snapshot} frames={frames} chat={chat} />
          </SceneWrapper>
        ))}
        {elements.length === 0 && (
          <div className="scene-live-empty">
            <strong>Diese Szene ist noch leer.</strong>
            <span>Im Studio Quellen hinzufügen und die Szene erneut live schalten.</span>
          </div>
        )}
      </div>
      {preview && <span className="scene-live-preview-badge">VORSCHAU · {scene.name}</span>}
    </div>
  )
}

function SceneWrapper({ element, children }: { element: SceneElement; children: ReactNode }) {
  return (
    <div
      className={`scene-live-element type-${element.type}`}
      style={{
        left: element.x,
        top: element.y,
        width: element.w,
        height: element.h,
        transform: `rotate(${element.rotation}deg)`,
        opacity: element.opacity,
        zIndex: element.zIndex,
      }}
    >
      {children}
    </div>
  )
}

function ArenaStage({
  snapshot,
  connected,
  loadError,
  style,
  theme,
  energy,
}: {
  snapshot: ArenaSnapshot
  connected: boolean
  loadError: string
  style: CSSProperties
  theme: ReturnType<typeof getShowTheme>
  energy: number
}) {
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

export function LivePage() {
  const params = useMemo(() => new URLSearchParams(window.location.search), [])
  const arenaOnly = useMemo(
    () => params.get('mode') === 'arena' || window.location.pathname === '/arena',
    [params],
  )
  const preview = params.get('preview') === '1'
  const [snapshot, setSnapshot] = useState<ArenaSnapshot | null>(null)
  const [liveScene, setLiveScene] = useState<Scene | null>(null)
  const [sceneReady, setSceneReady] = useState(arenaOnly)
  const [screenFrames, setScreenFrames] = useState<Record<string, string>>({})
  const [chat, setChat] = useState<ChatMessage[]>([])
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
      if (arenaOnly) return
      try {
        const result = await api.getLiveScene()
        if (!active) return
        setLiveScene(result.scene)
        setSceneReady(true)
      } catch {
        if (active) setSceneReady(true)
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
      if (active) setSnapshot(next)
    })
    socket.on('studio:state', (state: StudioState) => {
      if (!active) return
      if (state.liveScene !== undefined && !arenaOnly) {
        setLiveScene(state.liveScene)
        setSceneReady(true)
      }
      if (state.chat) setChat(state.chat.slice(-40))
    })
    socket.on('scene:live', (scene: Scene | null) => {
      if (!active || arenaOnly) return
      setLiveScene(scene)
      setSceneReady(true)
    })
    socket.on('screen:frames', (frames: Record<string, string>) => {
      if (active) setScreenFrames((prev) => ({ ...prev, ...frames }))
    })
    socket.on('screen:frame', (frame: { elementId: string; dataUrl: string }) => {
      if (!active) return
      setScreenFrames((prev) => ({ ...prev, [frame.elementId]: frame.dataUrl }))
    })
    socket.on('chat:message', (message: ChatMessage) => {
      if (active) setChat((prev) => [...prev.slice(-39), message])
    })
    socket.on('music:queue', (queue: Song[]) => {
      if (!active) return
      setSnapshot((prev) =>
        prev
          ? {
              ...prev,
              music: {
                playing: queue.find((song) => song.status === 'playing') ?? null,
                upcoming: queue.filter((song) => song.status !== 'playing').slice(0, 5),
              },
            }
          : prev,
      )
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
  }, [arenaOnly])

  const theme = useMemo(() => getShowTheme(snapshot?.gameId), [snapshot?.gameId])
  const energy = snapshot
    ? snapshot.status === 'finished'
      ? 0.28
      : 0.62 + Math.sin(snapshot.turn * 0.8) * 0.12 + Math.min(0.25, snapshot.actionCount * 0.01)
    : 0.5
  const style = {
    '--live-accent': theme.accent,
    '--live-accent-2': theme.accent2,
    '--live-accent-3': theme.accent3,
    '--live-bg-from': theme.bgFrom,
    '--live-bg-to': theme.bgTo,
  } as CSSProperties

  if (!arenaOnly && sceneReady && liveScene) {
    return (
      <LiveSceneStage
        scene={liveScene}
        snapshot={snapshot}
        frames={screenFrames}
        chat={chat}
        preview={preview}
      />
    )
  }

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

  return (
    <ArenaStage
      snapshot={snapshot}
      connected={connected}
      loadError={loadError}
      style={style}
      theme={theme}
      energy={energy}
    />
  )
}
