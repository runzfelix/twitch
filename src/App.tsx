import { useCallback, useEffect, useState } from 'react'
import type { MouseEvent as ReactMouseEvent } from 'react'
import { useStudio } from './hooks/useStudio'
import { StudioPage } from './pages/StudioPage'
import { LobbyPage } from './pages/LobbyPage'
import { PlayPage } from './pages/PlayPage'
import { LivePage } from './pages/LivePage'
import { TwitchCallbackPage } from './pages/TwitchCallbackPage'

function usePath() {
  const [path, setPath] = useState(() => window.location.pathname)
  useEffect(() => {
    const onPopState = () => setPath(window.location.pathname)
    window.addEventListener('popstate', onPopState)
    return () => window.removeEventListener('popstate', onPopState)
  }, [])
  const navigate = useCallback((to: string) => {
    if (to === window.location.pathname) return
    window.history.pushState({}, '', to)
    setPath(window.location.pathname)
    window.scrollTo({ top: 0, behavior: 'smooth' })
  }, [])
  return { path, navigate }
}

function StudioApp({
  path,
  navigate,
}: {
  path: string
  navigate: (to: string) => void
}) {
  const studio = useStudio()

  const handleNav = (to: string) => (event: ReactMouseEvent<HTMLAnchorElement>) => {
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return
    event.preventDefault()
    navigate(to)
  }

  const isLobby = path === '/lobby' || path.startsWith('/lobby/')
  const isPlay = path === '/play' || path.startsWith('/play/')
  const isTwitchCallback = path.startsWith('/twitch/callback')

  return (
    <div className="app-shell">
      <header className="topbar">
        <a className="brand" href="/" onClick={handleNav('/')}>
          <span className="brand-mark" aria-hidden="true">
            TS
          </span>
          <span>
            Twitch <strong>Studio</strong>
          </span>
        </a>
        <nav className="main-nav" aria-label="Hauptnavigation">
          <a
            href="/"
            className={!isLobby && !isPlay && !isTwitchCallback ? 'is-active' : ''}
            onClick={handleNav('/')}
          >
            Studio
          </a>
          <a href="/lobby" className={isLobby ? 'is-active' : ''} onClick={handleNav('/lobby')}>
            Lobby
          </a>
          <a href="/play" className={isPlay ? 'is-active' : ''} onClick={handleNav('/play')}>
            Spielen
          </a>
          <a href="/live" target="_blank" rel="noreferrer">
            Live-Bühne ↗
          </a>
        </nav>
        <div className="topbar-status" title="Socket.IO Verbindung">
          <span className={`connection-dot ${studio.connected ? 'online' : ''}`} />
          <span className="small">{studio.connected ? 'Live verbunden' : 'Verbinde…'}</span>
        </div>
      </header>

      {isTwitchCallback ? (
        <TwitchCallbackPage navigate={navigate} />
      ) : isPlay ? (
        <PlayPage studio={studio} path={path} navigate={navigate} />
      ) : isLobby ? (
        <LobbyPage studio={studio} navigate={navigate} />
      ) : (
        <StudioPage studio={studio} />
      )}

      <footer className="app-footer">
        <span className="muted small">
          Twitch Studio Prototyp · React + Vite + Express + Socket.IO · Medienrechte und
          Twitch-AGB beachten
        </span>
      </footer>
    </div>
  )
}

export default function App() {
  const { path, navigate } = usePath()
  if (path === '/live' || path === '/arena' || path.startsWith('/live/')) {
    return <LivePage />
  }
  return <StudioApp path={path} navigate={navigate} />
}
