import { useEffect, useMemo, useRef, useState } from 'react'
import type { FormEvent } from 'react'
import {
  Check,
  Copy,
  Gamepad2,
  Link2,
  MessageSquare,
  Send,
  Swords,
  Trophy,
  UserPlus,
  Users,
  X,
} from 'lucide-react'
import type { StudioApi } from '../hooks/useStudio'
import { api, errorMessage } from '../lib/api'
import type {
  Game,
  GameCategory,
  MatchFormat,
  Player,
  PlayerProfile,
} from '../types'
import { MusicQueue } from '../components/MusicQueue'

const PLAYER_KEY = 'twitch-studio-player'
const FORMATS: MatchFormat[] = ['BO3', 'BO5', 'BO7', 'FIRST_TO_20']

const CATEGORY_LABELS: Record<GameCategory | 'all', string> = {
  all: 'Alle',
  board: 'Brettspiel',
  action: 'Action',
  memory: 'Gedächtnis',
  reflex: 'Reflexe',
  strategy: 'Strategie',
}

const STATUS_LABELS: Record<Player['status'], string> = {
  ready: 'Bereit',
  playing: 'Im Spiel',
  inactive: 'Inaktiv',
}

function createPlayerId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `player-${crypto.randomUUID()}`
  }
  return `player-${Date.now()}-${Math.random().toString(36).slice(2)}`
}

function loadStoredPlayer(): Player | null {
  try {
    const raw = localStorage.getItem(PLAYER_KEY)
    if (!raw) return null
    const parsed = JSON.parse(raw) as Partial<Player>
    if (typeof parsed.id === 'string' && typeof parsed.name === 'string') {
      return {
        id: parsed.id,
        name: parsed.name,
        elo: parsed.elo ?? 1200,
        wins: parsed.wins ?? 0,
        losses: parsed.losses ?? 0,
        status: parsed.status ?? 'ready',
        lastSeen: parsed.lastSeen ?? Date.now(),
      }
    }
  } catch {
    // ignore corrupt storage
  }
  return null
}

function formatRelativeTime(timestamp: number): string {
  const diff = Date.now() - timestamp
  if (diff < 60_000) return 'gerade eben'
  if (diff < 3_600_000) return `vor ${Math.floor(diff / 60_000)} Min.`
  if (diff < 86_400_000) return `vor ${Math.floor(diff / 3_600_000)} Std.`
  return new Date(timestamp).toLocaleString('de-DE')
}

export function LobbyPage({
  studio,
  navigate,
}: {
  studio: StudioApi
  navigate: (to: string) => void
}) {
  const { joinPlayer, sendHeartbeat } = studio
  const [player, setPlayer] = useState<Player | null>(loadStoredPlayer)
  const [nameInput, setNameInput] = useState(player?.name ?? '')
  const [joinBusy, setJoinBusy] = useState(false)
  const [joinError, setJoinError] = useState('')

  const [games, setGames] = useState<Game[]>([])
  const [gamesError, setGamesError] = useState('')
  const [category, setCategory] = useState<GameCategory | 'all'>('all')
  const [gameSearch, setGameSearch] = useState('')

  const [opponentId, setOpponentId] = useState('')
  const [selectedGameId, setSelectedGameId] = useState('')
  const [format, setFormat] = useState<MatchFormat>('BO3')
  const [challengeBusy, setChallengeBusy] = useState(false)
  const [challengeMessage, setChallengeMessage] = useState('')
  const [challengeError, setChallengeError] = useState('')

  const [chatInput, setChatInput] = useState('')
  const [copyState, setCopyState] = useState<'idle' | 'copied' | 'error'>('idle')
  const [profile, setProfile] = useState<PlayerProfile | null>(null)
  const [profileError, setProfileError] = useState('')

  const chatEndRef = useRef<HTMLDivElement | null>(null)
  const joinedRef = useRef(false)

  const livePlayer = useMemo(
    () => (player ? studio.players.find((entry) => entry.id === player.id) ?? player : null),
    [player, studio.players],
  )

  useEffect(() => {
    api
      .getGames()
      .then((data) => {
        setGames(data.games)
        setSelectedGameId((current) => current || data.games[0]?.id || '')
      })
      .catch((error) => setGamesError(errorMessage(error)))
  }, [])

  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ block: 'nearest' })
  }, [studio.chat.length])

  useEffect(() => {
    if (!player || joinedRef.current) return
    joinedRef.current = true
    joinPlayer(player.id, player.name)
      .then((updated) => {
        setPlayer((current) => (current && current.id === updated.id ? updated : current))
      })
      .catch(() => undefined)
  }, [player, joinPlayer])

  const livePlayerId = livePlayer?.id ?? ''

  useEffect(() => {
    if (!livePlayerId || !studio.connected) return
    sendHeartbeat(livePlayerId)
    const interval = setInterval(() => sendHeartbeat(livePlayerId), 10_000)
    return () => clearInterval(interval)
  }, [livePlayerId, studio.connected, sendHeartbeat])

  const handleJoin = async (event: FormEvent) => {
    event.preventDefault()
    const trimmed = nameInput.trim()
    if (!trimmed) {
      setJoinError('Bitte einen Namen eingeben.')
      return
    }
    setJoinBusy(true)
    setJoinError('')
    try {
      const id = player?.id ?? createPlayerId()
      const joined = await joinPlayer(id, trimmed)
      setPlayer(joined)
      try {
        localStorage.setItem(PLAYER_KEY, JSON.stringify(joined))
      } catch {
        // ignore storage failures
      }
      joinedRef.current = true
    } catch (error) {
      setJoinError(errorMessage(error))
    } finally {
      setJoinBusy(false)
    }
  }

  const handleLogout = () => {
    try {
      localStorage.removeItem(PLAYER_KEY)
    } catch {
      // ignore
    }
    setPlayer(null)
    setNameInput('')
    joinedRef.current = false
  }

  const handleCreateChallenge = async (event: FormEvent) => {
    event.preventDefault()
    if (!livePlayer) return
    if (!opponentId) {
      setChallengeError('Bitte einen Gegner auswählen.')
      return
    }
    const game = games.find((entry) => entry.id === selectedGameId)
    if (!game) {
      setChallengeError('Bitte ein Spiel auswählen.')
      return
    }
    setChallengeBusy(true)
    setChallengeError('')
    setChallengeMessage('')
    try {
      await studio.createChallenge(livePlayer.id, opponentId, game.id, format)
      const opponent = studio.players.find((entry) => entry.id === opponentId)
      setChallengeMessage(
        `Herausforderung an ${opponent?.name ?? 'Gegner'} für ${game.name} (${format}) gesendet.`,
      )
      setOpponentId('')
    } catch (error) {
      setChallengeError(errorMessage(error))
    } finally {
      setChallengeBusy(false)
    }
  }

  const handleRespond = async (challengeId: string, accept: boolean) => {
    setChallengeError('')
    try {
      await studio.respondChallenge(challengeId, accept)
    } catch (error) {
      setChallengeError(errorMessage(error))
    }
  }

  const handleReport = async (matchId: string, winnerId: string) => {
    setChallengeError('')
    try {
      await studio.reportResult(matchId, winnerId)
    } catch (error) {
      setChallengeError(errorMessage(error))
    }
  }

  const handleSendChat = (event: FormEvent) => {
    event.preventDefault()
    if (!livePlayer) return
    const text = chatInput.trim()
    if (!text) return
    studio.sendChat(livePlayer.name, text, livePlayer.id)
    setChatInput('')
  }

  const showProfile = async (id: string) => {
    setProfileError('')
    try {
      const data = await api.getPlayer(id)
      setProfile(data)
    } catch (error) {
      setProfileError(errorMessage(error))
    }
  }

  const lobbyUrl =
    studio.lobbyLink || (typeof window !== 'undefined' ? `${window.location.origin}/lobby` : '')

  const copyLobbyLink = async () => {
    let copied = false
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(lobbyUrl)
        copied = true
      }
    } catch {
      copied = false
    }
    if (!copied) {
      try {
        const textarea = document.createElement('textarea')
        textarea.value = lobbyUrl
        textarea.setAttribute('readonly', '')
        textarea.style.position = 'fixed'
        textarea.style.opacity = '0'
        document.body.appendChild(textarea)
        textarea.select()
        copied = document.execCommand('copy')
        textarea.remove()
      } catch {
        copied = false
      }
    }
    setCopyState(copied ? 'copied' : 'error')
    if (copied) setTimeout(() => setCopyState('idle'), 2000)
  }

  const sortedPlayers = useMemo(
    () => [...studio.players].sort((a, b) => b.elo - a.elo || a.name.localeCompare(b.name)),
    [studio.players],
  )

  const filteredGames = useMemo(() => {
    const query = gameSearch.trim().toLowerCase()
    return games.filter((game) => {
      if (category !== 'all' && game.category !== category) return false
      if (!query) return true
      return (
        game.name.toLowerCase().includes(query) ||
        game.description.toLowerCase().includes(query)
      )
    })
  }, [games, category, gameSearch])

  const openChallenges = useMemo(
    () =>
      studio.challenges
        .filter((challenge) => challenge.status === 'pending')
        .sort((a, b) => b.createdAt - a.createdAt),
    [studio.challenges],
  )

  const activeMatches = useMemo(
    () =>
      studio.matches
        .filter((match) => match.status !== 'finished')
        .sort((a, b) => b.startedAt - a.startedAt),
    [studio.matches],
  )

  const finishedMatches = useMemo(
    () =>
      studio.matches
        .filter((match) => match.status === 'finished')
        .sort((a, b) => (b.finishedAt ?? b.startedAt) - (a.finishedAt ?? a.startedAt))
        .slice(0, 8),
    [studio.matches],
  )

  const playerName = (id: string) =>
    studio.players.find((entry) => entry.id === id)?.name ?? 'Unbekannt'

  return (
    <div className="page lobby-page">
      <section className="panel lobby-hero">
        <div className="hero-copy">
          <span className="eyebrow">Public Arena</span>
          <h1>Lobby &amp; Matchmaking</h1>
          <p className="muted">
            Tritt der Lobby bei, fordere Spieler zu einem der 50 Spiele heraus, chatte live und
            stimme über die Musik-Queue ab.
          </p>
        </div>
        {!livePlayer ? (
          <form className="join-form" onSubmit={handleJoin}>
            <label className="field">
              <span>Spielername</span>
              <input
                type="text"
                value={nameInput}
                onChange={(event) => setNameInput(event.target.value)}
                placeholder="Dein Name"
                maxLength={40}
                aria-label="Spielername"
              />
            </label>
            <button type="submit" className="btn btn-primary" disabled={joinBusy}>
              <UserPlus size={16} /> {joinBusy ? 'Trete bei…' : 'Lobby beitreten'}
            </button>
            {joinError && (
              <p className="form-error" role="alert">
                {joinError}
              </p>
            )}
          </form>
        ) : (
          <div className="player-banner">
            <div className="player-identity">
              <span className="avatar">{livePlayer.name.slice(0, 1).toUpperCase()}</span>
              <div>
                <strong>{livePlayer.name}</strong>
                <span className="muted small">
                  Elo {livePlayer.elo} · {livePlayer.wins}W / {livePlayer.losses}L ·{' '}
                  {STATUS_LABELS[livePlayer.status]}
                </span>
              </div>
            </div>
            <div className="button-row">
              <button type="button" className="btn btn-small" onClick={() => showProfile(livePlayer.id)}>
                Profil
              </button>
              <button type="button" className="btn btn-small" onClick={handleLogout}>
                Abmelden
              </button>
            </div>
          </div>
        )}
        <div className="lobby-link-row">
          <Link2 size={16} />
          <span className="muted small">Lobby-Link:</span>
          <code className="lobby-link" title={lobbyUrl}>
            {lobbyUrl}
          </code>
          <button
            type="button"
            className="btn btn-small"
            onClick={copyLobbyLink}
            aria-live="polite"
            title={copyState === 'error' ? 'Kopieren nicht möglich – Link manuell markieren' : lobbyUrl}
          >
            {copyState === 'copied' ? <Check size={14} /> : <Copy size={14} />}
            {copyState === 'copied'
              ? 'Kopiert'
              : copyState === 'error'
                ? 'Manuell kopieren'
                : 'Kopieren'}
          </button>
        </div>
        {profileError && <p className="form-error">{profileError}</p>}
      </section>

      <div className="lobby-grid">
        <section className="panel players-panel">
          <div className="panel-header">
            <h2>
              <Users size={18} /> Spieler
            </h2>
            <span className="badge">{studio.players.length} online</span>
          </div>
          <div className="player-list">
            {sortedPlayers.length === 0 && (
              <p className="muted">Noch keine Spieler in der Lobby.</p>
            )}
            {sortedPlayers.map((entry, index) => (
              <div
                key={entry.id}
                className={`player-card ${entry.id === livePlayer?.id ? 'is-self' : ''}`}
              >
                <div className="player-rank">#{index + 1}</div>
                <div className="player-main">
                  <button
                    type="button"
                    className="player-name-btn"
                    onClick={() => showProfile(entry.id)}
                    title="Profil anzeigen"
                  >
                    {entry.name}
                  </button>
                  <span className="muted small">
                    Elo {entry.elo} · {entry.wins}W / {entry.losses}L
                  </span>
                </div>
                <span className={`status-pill status-${entry.status}`}>
                  {STATUS_LABELS[entry.status]}
                </span>
                {livePlayer && entry.id !== livePlayer.id && (
                  <button
                    type="button"
                    className="btn btn-small"
                    onClick={() => {
                      setOpponentId(entry.id)
                      setChallengeMessage('')
                      setChallengeError('')
                    }}
                  >
                    <Swords size={14} /> Fordern
                  </button>
                )}
              </div>
            ))}
          </div>
        </section>

        <section className="panel challenges-panel">
          <div className="panel-header">
            <h2>
              <Swords size={18} /> Herausforderungen &amp; Matches
            </h2>
          </div>
          {livePlayer ? (
            <form className="challenge-form" onSubmit={handleCreateChallenge}>
              <label className="field">
                <span>Gegner</span>
                <select
                  value={opponentId}
                  onChange={(event) => setOpponentId(event.target.value)}
                  aria-label="Gegner auswählen"
                >
                  <option value="">Gegner wählen…</option>
                  {sortedPlayers
                    .filter((entry) => entry.id !== livePlayer.id)
                    .map((entry) => (
                      <option key={entry.id} value={entry.id}>
                        {entry.name} (Elo {entry.elo})
                      </option>
                    ))}
                </select>
              </label>
              <label className="field">
                <span>Spiel</span>
                <select
                  value={selectedGameId}
                  onChange={(event) => setSelectedGameId(event.target.value)}
                  aria-label="Spiel auswählen"
                >
                  {games.map((game) => (
                    <option key={game.id} value={game.id}>
                      {game.name}
                    </option>
                  ))}
                </select>
              </label>
              <label className="field">
                <span>Format</span>
                <select
                  value={format}
                  onChange={(event) => setFormat(event.target.value as MatchFormat)}
                  aria-label="Match-Format"
                >
                  {FORMATS.map((entry) => (
                    <option key={entry} value={entry}>
                      {entry}
                    </option>
                  ))}
                </select>
              </label>
              <button type="submit" className="btn btn-primary" disabled={challengeBusy}>
                <Swords size={16} /> {challengeBusy ? 'Sende…' : 'Herausfordern'}
              </button>
              {challengeMessage && <p className="form-info">{challengeMessage}</p>}
              {challengeError && (
                <p className="form-error" role="alert">
                  {challengeError}
                </p>
              )}
            </form>
          ) : (
            <p className="muted small">Tritt der Lobby bei, um Herausforderungen zu senden.</p>
          )}

          <div className="challenge-list">
            {openChallenges.length === 0 && (
              <p className="muted small">Keine offenen Herausforderungen.</p>
            )}
            {openChallenges.map((challenge) => {
              const incoming = challenge.toId === livePlayer?.id
              return (
                <div key={challenge.id} className="challenge-item">
                  <div>
                    <strong>
                      {playerName(challenge.fromId)} → {playerName(challenge.toId)}
                    </strong>
                    <span className="muted small">
                      {challenge.gameName} · {challenge.format} ·{' '}
                      {formatRelativeTime(challenge.createdAt)}
                    </span>
                  </div>
                  {incoming ? (
                    <div className="button-row">
                      <button
                        type="button"
                        className="btn btn-small btn-primary"
                        onClick={() => handleRespond(challenge.id, true)}
                      >
                        <Check size={14} /> Annehmen
                      </button>
                      <button
                        type="button"
                        className="btn btn-small"
                        onClick={() => handleRespond(challenge.id, false)}
                      >
                        <X size={14} /> Ablehnen
                      </button>
                    </div>
                  ) : (
                    <span className="status-pill">wartet</span>
                  )}
                </div>
              )
            })}
          </div>

          <div className="panel-divider" />
          <div className="panel-header">
            <h2>
              <Trophy size={18} /> Aktive Matches
            </h2>
          </div>
          <div className="match-list">
            {activeMatches.length === 0 && (
              <p className="muted small">Keine aktiven Matches.</p>
            )}
            {activeMatches.map((match) => (
              <div key={match.id} className="match-item">
                <div className="match-info">
                  <strong>{match.gameName}</strong>
                  <span className="muted small">
                    {playerName(match.playerIds[0])} vs. {playerName(match.playerIds[1])} ·{' '}
                    {match.format} · {match.status}
                  </span>
                </div>
                {livePlayer && match.playerIds.includes(livePlayer.id) && (
                  <div className="button-row wrap">
                    <button
                      type="button"
                      className="btn btn-small btn-primary"
                      onClick={() => navigate(`/play/${match.id}`)}
                    >
                      <Gamepad2 size={14} /> Spielen
                    </button>
                    {match.playerIds.map((id) => (
                      <button
                        key={id}
                        type="button"
                        className="btn btn-small"
                        onClick={() => handleReport(match.id, id)}
                      >
                        Sieg: {playerName(id)}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            ))}
          </div>

          {finishedMatches.length > 0 && (
            <>
              <div className="panel-divider" />
              <h3>Letzte Ergebnisse</h3>
              <div className="match-list">
                {finishedMatches.map((match) => (
                  <div key={match.id} className="match-item finished">
                    <div className="match-info">
                      <strong>{match.gameName}</strong>
                      <span className="muted small">
                        {playerName(match.playerIds[0])} vs. {playerName(match.playerIds[1])} ·
                        Sieger: {match.winnerId ? playerName(match.winnerId) : '—'}
                      </span>
                    </div>
                    <div className="button-row wrap">
                      <span className="muted small">
                        {formatRelativeTime(match.finishedAt ?? match.startedAt)}
                      </span>
                      <button
                        type="button"
                        className="btn btn-small"
                        onClick={() => navigate(`/play/${match.id}`)}
                      >
                        Replay
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </>
          )}
        </section>

        <section className="panel chat-panel">
          <div className="panel-header">
            <h2>
              <MessageSquare size={18} /> Live-Chat
            </h2>
          </div>
          <div className="chat-messages" aria-live="polite">
            {studio.chat.length === 0 && (
              <p className="muted small">Noch keine Nachrichten. Sag Hallo!</p>
            )}
            {studio.chat.map((message) => (
              <div key={message.id} className="chat-message">
                <span className="chat-author">{message.name}</span>
                <span className="chat-text">{message.text}</span>
                <span className="chat-time">
                  {new Date(message.timestamp).toLocaleTimeString('de-DE', {
                    hour: '2-digit',
                    minute: '2-digit',
                  })}
                </span>
              </div>
            ))}
            <div ref={chatEndRef} />
          </div>
          <form className="chat-form" onSubmit={handleSendChat}>
            <input
              type="text"
              value={chatInput}
              onChange={(event) => setChatInput(event.target.value)}
              placeholder={livePlayer ? 'Nachricht schreiben…' : 'Erst beitreten'}
              maxLength={500}
              disabled={!livePlayer}
              aria-label="Chat-Nachricht"
            />
            <button type="submit" className="btn btn-primary" disabled={!livePlayer || !chatInput.trim()}>
              <Send size={15} />
            </button>
          </form>
        </section>

        <div className="lobby-music">
          <MusicQueue
            queue={studio.musicQueue}
            onAdd={studio.queueSong}
            onRemove={studio.deleteSong}
            onPlay={studio.playSong}
            defaultRequestedBy={livePlayer?.name ?? 'chat'}
          />
        </div>

        <section className="panel games-panel">
          <div className="panel-header">
            <h2>
              <Gamepad2 size={18} /> Spiele-Katalog
            </h2>
            <span className="badge">{filteredGames.length} / {games.length}</span>
          </div>
          {gamesError && <p className="form-error">{gamesError}</p>}
          <div className="game-filters">
            <div className="category-tabs" role="tablist" aria-label="Spielkategorien">
              {(Object.keys(CATEGORY_LABELS) as Array<GameCategory | 'all'>).map((key) => (
                <button
                  key={key}
                  type="button"
                  role="tab"
                  aria-selected={category === key}
                  className={`tab ${category === key ? 'is-active' : ''}`}
                  onClick={() => setCategory(key)}
                >
                  {CATEGORY_LABELS[key]}
                </button>
              ))}
            </div>
            <input
              type="search"
              placeholder="Spiele suchen…"
              value={gameSearch}
              onChange={(event) => setGameSearch(event.target.value)}
              aria-label="Spiele suchen"
            />
          </div>
          <div className="games-grid">
            {filteredGames.map((game) => (
              <article
                key={game.id}
                className={`game-card ${selectedGameId === game.id ? 'is-selected' : ''}`}
              >
                <div className="game-card-head">
                  <span className={`category-badge category-${game.category}`}>
                    {CATEGORY_LABELS[game.category]}
                  </span>
                  <span className="muted small">{game.id}</span>
                </div>
                <h3>{game.name}</h3>
                <p className="muted small">{game.description}</p>
                <div className="game-card-actions">
                  <button
                    type="button"
                    className="btn btn-small btn-primary"
                    onClick={() => navigate(`/play?game=${game.id}`)}
                  >
                    <Gamepad2 size={14} /> Spielen
                  </button>
                  <button
                    type="button"
                    className="btn btn-small"
                    onClick={() => {
                      setSelectedGameId(game.id)
                      setChallengeMessage('')
                    }}
                  >
                    {selectedGameId === game.id ? <Check size={14} /> : null}
                    {selectedGameId === game.id ? 'Ausgewählt' : 'Als Spiel wählen'}
                  </button>
                </div>
              </article>
            ))}
          </div>
        </section>
      </div>

      {profile && (
        <div className="modal-backdrop" onClick={() => setProfile(null)}>
          <div
            className="modal panel"
            role="dialog"
            aria-modal="true"
            aria-label={`Profil von ${profile.player.name}`}
            onClick={(event) => event.stopPropagation()}
          >
            <div className="panel-header">
              <h2>{profile.player.name}</h2>
              <button type="button" className="btn btn-small" onClick={() => setProfile(null)}>
                Schließen
              </button>
            </div>
            <div className="profile-stats">
              <div>
                <span className="muted small">Elo</span>
                <strong>{profile.player.elo}</strong>
              </div>
              <div>
                <span className="muted small">Siege</span>
                <strong>{profile.player.wins}</strong>
              </div>
              <div>
                <span className="muted small">Niederlagen</span>
                <strong>{profile.player.losses}</strong>
              </div>
            </div>
            <h3>Elo-Historie</h3>
            {profile.history.length === 0 ? (
              <p className="muted small">Noch keine abgeschlossenen Matches.</p>
            ) : (
              <ul className="history-list">
                {profile.history
                  .slice()
                  .reverse()
                  .map((entry) => (
                    <li key={entry.matchId}>
                      <span>{entry.gameName}</span>
                      <span className={entry.won ? 'win' : 'loss'}>
                        {entry.won ? 'Sieg' : 'Niederlage'}
                      </span>
                      <span className="muted small">{formatRelativeTime(entry.finishedAt)}</span>
                    </li>
                  ))}
              </ul>
            )}
          </div>
        </div>
      )}
    </div>
  )
}
