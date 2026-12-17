import { useCallback, useEffect, useRef, useState } from 'react'
import { io } from 'socket.io-client'
import type { Socket } from 'socket.io-client'
import { SOCKET_URL, api } from '../lib/api'
import type {
  Challenge,
  ChatMessage,
  Match,
  MatchFormat,
  Player,
  Scene,
  Song,
  StudioState,
} from '../types'

function upsertById<T extends { id: string }>(items: T[], entry: T): T[] {
  const index = items.findIndex((item) => item.id === entry.id)
  if (index < 0) return [...items, entry]
  return items.map((item) => (item.id === entry.id ? entry : item))
}

export function useStudio() {
  const [connected, setConnected] = useState(false)
  const [loading, setLoading] = useState(true)
  const [players, setPlayers] = useState<Player[]>([])
  const [matches, setMatches] = useState<Match[]>([])
  const [musicQueue, setMusicQueue] = useState<Song[]>([])
  const [challenges, setChallenges] = useState<Challenge[]>([])
  const [chat, setChat] = useState<ChatMessage[]>([])
  const [liveScene, setLiveScene] = useState<Scene | null>(null)
  const [lobbyLink, setLobbyLink] = useState('')
  const socketRef = useRef<Socket | null>(null)

  const applyState = useCallback((state: StudioState) => {
    setPlayers(state.players ?? [])
    setMatches(state.matches ?? [])
    setMusicQueue(state.musicQueue ?? [])
    setChallenges(state.challenges ?? [])
    setLobbyLink(state.lobbyLink ?? '')
    if (state.chat) setChat(state.chat.slice(-200))
    if (state.liveScene !== undefined) setLiveScene(state.liveScene)
  }, [])

  const refresh = useCallback(async () => {
    try {
      const state = await api.getState()
      applyState(state)
    } catch (error) {
      console.warn('Konnte Zustand nicht laden:', error)
    }
  }, [applyState])

  useEffect(() => {
    const socket = io(SOCKET_URL, {
      transports: ['websocket', 'polling'],
      reconnection: true,
      reconnectionAttempts: Infinity,
      reconnectionDelay: 500,
      reconnectionDelayMax: 5000,
      randomizationFactor: 0.3,
    })
    socketRef.current = socket

    socket.on('connect', () => {
      setConnected(true)
      void refresh()
    })
    socket.on('disconnect', () => setConnected(false))
    socket.on('studio:state', (state: StudioState) => {
      applyState(state)
      setLoading(false)
    })
    socket.on('players:update', (nextPlayers: Player[]) => setPlayers(nextPlayers))
    socket.on('music:queue', (queue: Song[]) => setMusicQueue(queue))
    socket.on('challenges:update', (nextChallenges: Challenge[]) =>
      setChallenges(nextChallenges),
    )
    socket.on('match:update', (match: Match) => setMatches((prev) => upsertById(prev, match)))
    socket.on('match:finished', (match: Match) =>
      setMatches((prev) => upsertById(prev, match)),
    )
    socket.on('chat:message', (message: ChatMessage) =>
      setChat((prev) => [...prev.slice(-199), message]),
    )
    socket.on('scene:live', (scene: Scene | null) => setLiveScene(scene))

    // oxlint-disable-next-line react/set-state-in-effect
    refresh().finally(() => setLoading(false))

    return () => {
      socket.removeAllListeners()
      socket.disconnect()
      socketRef.current = null
    }
  }, [applyState, refresh])

  const joinPlayer = useCallback(async (id: string, name: string) => {
    const player = await api.joinPlayer(id, name)
    setPlayers((prev) => upsertById(prev, player))
    return player
  }, [])

  const sendHeartbeat = useCallback((id: string) => {
    socketRef.current?.emit('heartbeat', { id })
  }, [])

  const sendChat = useCallback((name: string, text: string, playerId?: string) => {
    socketRef.current?.emit('chat:message', { name, text, playerId })
  }, [])

  const sendScreenFrame = useCallback((elementId: string, dataUrl: string) => {
    socketRef.current?.emit('studio:screen-frame', { elementId, dataUrl })
  }, [])

  const createChallenge = useCallback(
    async (fromId: string, toId: string, gameId: string, format: MatchFormat) => {
      const challenge = await api.createChallenge({ fromId, toId, gameId, format })
      setChallenges((prev) => upsertById(prev, challenge))
      return challenge
    },
    [],
  )

  const respondChallenge = useCallback(async (id: string, accept: boolean) => {
    const result = await api.respondChallenge(id, accept)
    setChallenges((prev) => upsertById(prev, result.challenge))
    if (result.match) setMatches((prev) => upsertById(prev, result.match as Match))
    return result
  }, [])

  const createMatch = useCallback(
    async (
      gameId: string,
      gameName: string,
      playerIds: [string, string],
      format: MatchFormat,
    ) => {
      const match = await api.createMatch({ gameId, gameName, playerIds, format })
      setMatches((prev) => upsertById(prev, match))
      return match
    },
    [],
  )

  const reportResult = useCallback(async (matchId: string, winnerId: string) => {
    const match = await api.reportResult(matchId, winnerId)
    setMatches((prev) => upsertById(prev, match))
    return match
  }, [])

  const applyMatchAction = useCallback(
    async (matchId: string, playerId: string, action: { type: string; [key: string]: unknown }) => {
      const match = await api.applyMatchAction(matchId, playerId, action)
      setMatches((prev) => upsertById(prev, match))
      return match
    },
    [],
  )

  const queueSong = useCallback(
    async (input: { title?: string; url: string; requestedBy: string }) => {
      const song = await api.queueSong(input)
      setMusicQueue((prev) => upsertById(prev, song))
      return song
    },
    [],
  )

  const playSong = useCallback(async (id: string) => {
    const song = await api.playSong(id)
    setMusicQueue((prev) =>
      prev.map((entry) => ({
        ...entry,
        status: entry.id === song.id ? 'playing' : 'queued',
      })),
    )
    return song
  }, [])

  const deleteSong = useCallback(async (id: string) => {
    await api.deleteSong(id)
    setMusicQueue((prev) => prev.filter((entry) => entry.id !== id))
  }, [])

  return {
    connected,
    loading,
    players,
    matches,
    musicQueue,
    challenges,
    chat,
    liveScene,
    lobbyLink,
    refresh,
    joinPlayer,
    sendHeartbeat,
    sendChat,
    sendScreenFrame,
    createChallenge,
    respondChallenge,
    createMatch,
    reportResult,
    applyMatchAction,
    queueSong,
    playSong,
    deleteSong,
  }
}

export type StudioApi = ReturnType<typeof useStudio>
