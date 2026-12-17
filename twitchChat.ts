import { connect } from 'node:tls'
import type { TLSSocket } from 'node:tls'
import type { Song, TwitchChatStatus } from './src/types.ts'

export interface IrcMessage {
  tags: Record<string, string>
  prefix: string
  nick: string
  command: string
  params: string[]
  trailing: string
}

export interface ChatCommand {
  command: string
  args: string[]
}

export interface QueueSummary {
  playing: Song | null
  upcoming: Song[]
}

export interface TwitchChatBotOptions {
  channel?: string
  username?: string
  token?: string
  publicUrl?: string
  minSendIntervalMs?: number
  onSongRequest?: (input: {
    url: string
    requestedBy: string
  }) => Promise<{ ok: boolean; message: string }>
  onMessage?: (message: { name: string; text: string }) => void
  getQueueSummary?: () => QueueSummary
  onReady?: () => void
  onStatusChange?: (status: TwitchChatStatus) => void
}

export function normalizeChannel(value: string | undefined): string {
  return (value ?? '')
    .trim()
    .replace(/^[#@]+/, '')
    .toLowerCase()
}

export function normalizeTwitchToken(value: string | undefined): string {
  return (value ?? '').trim().replace(/^oauth:/i, '')
}

function unescapeIrcTag(value: string): string {
  return value
    .replace(/\\s/g, ' ')
    .replace(/\\:/g, ';')
    .replace(/\\\\/g, '\\')
    .replace(/\\r/g, '\r')
    .replace(/\\n/g, '\n')
}

export function parseIrcLine(rawLine: string): IrcMessage | null {
  const line = rawLine.replace(/\r$/, '')
  if (!line.trim()) return null
  let rest = line
  const tags: Record<string, string> = {}

  if (rest.startsWith('@')) {
    const space = rest.indexOf(' ')
    if (space < 0) return null
    const tagPart = rest.slice(1, space)
    for (const pair of tagPart.split(';')) {
      if (!pair) continue
      const equals = pair.indexOf('=')
      if (equals < 0) tags[pair] = ''
      else tags[pair.slice(0, equals)] = unescapeIrcTag(pair.slice(equals + 1))
    }
    rest = rest.slice(space + 1).trimStart()
  }

  let prefix = ''
  if (rest.startsWith(':')) {
    const space = rest.indexOf(' ')
    if (space < 0) return null
    prefix = rest.slice(1, space)
    rest = rest.slice(space + 1).trimStart()
  }

  let trailing = ''
  const trailingIndex = rest.indexOf(' :')
  if (trailingIndex >= 0) {
    trailing = rest.slice(trailingIndex + 2)
    rest = rest.slice(0, trailingIndex)
  } else if (rest.startsWith(':')) {
    trailing = rest.slice(1)
    rest = ''
  }

  const tokens = rest.split(/\s+/).filter(Boolean)
  if (tokens.length === 0) return null
  const command = tokens[0].toUpperCase()
  const params = tokens.slice(1)
  const nick = prefix.split('!')[0].split('@')[0]
  return { tags, prefix, nick, command, params, trailing }
}

export function parseChatCommand(message: string): ChatCommand | null {
  const trimmed = message.trim()
  if (!trimmed.startsWith('!')) return null
  const tokens = trimmed.slice(1).split(/\s+/).filter(Boolean)
  if (tokens.length === 0) return null
  return { command: tokens[0].toLowerCase(), args: tokens.slice(1) }
}

export function sanitizeChatMessage(message: string): string {
  return message.replace(/[\r\n]+/g, ' ').trim().slice(0, 450)
}

export function buildRoundAnnouncement(input: {
  round: number
  gameName: string
  gameIndex: number
  gameCount: number
  publicUrl: string
}): string {
  const base = input.publicUrl.trim().replace(/\/+$/, '')
  return `🎮 Runde ${input.round} · Spiel ${input.gameIndex + 1}/${input.gameCount}: ${input.gameName} ist live! 👉 Arena: ${base}/live · Mitspielen: ${base}/lobby`
}

/**
 * Minimal Twitch IRC bot using Twitch's TLS chat endpoint.
 * Handles reconnect, PING/PONG, rate-limited outbound messages and chat
 * commands such as !sr even when no local browser or OBS is running.
 */
export class TwitchChatBot {
  private channel: string
  private username: string
  private token: string
  private readonly publicUrl: string
  private readonly minSendIntervalMs: number
  private readonly onSongRequest?: TwitchChatBotOptions['onSongRequest']
  private readonly onMessage?: TwitchChatBotOptions['onMessage']
  private readonly getQueueSummary?: TwitchChatBotOptions['getQueueSummary']
  private readonly onReady?: TwitchChatBotOptions['onReady']
  private readonly onStatusChange?: TwitchChatBotOptions['onStatusChange']

  private wanted = false
  private socket: TLSSocket | null = null
  private connected = false
  private joined = false
  private readyNotified = false
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null
  private flushTimer: ReturnType<typeof setTimeout> | null = null
  private reconnectAttempts = 0
  private messagesSent = 0
  private commandsHandled = 0
  private lastError: string | undefined
  private readonly queue: string[] = []
  private buffer = ''

  constructor(options: TwitchChatBotOptions = {}) {
    this.channel = normalizeChannel(options.channel)
    this.username = normalizeChannel(options.username)
    this.token = normalizeTwitchToken(options.token)
    this.publicUrl = (options.publicUrl ?? '').trim().replace(/\/+$/, '')
    this.minSendIntervalMs = Math.max(500, options.minSendIntervalMs ?? 1200)
    this.onSongRequest = options.onSongRequest
    this.onMessage = options.onMessage
    this.getQueueSummary = options.getQueueSummary
    this.onReady = options.onReady
    this.onStatusChange = options.onStatusChange
  }

  get configured() {
    return Boolean(this.channel && this.username && this.token)
  }

  get isConnected() {
    return this.connected && this.joined
  }

  getStatus(): TwitchChatStatus {
    const status: TwitchChatStatus = {
      configured: this.configured,
      connected: this.connected,
      joined: this.joined,
      channel: this.channel || null,
      username: this.username || null,
      messagesSent: this.messagesSent,
      commandsHandled: this.commandsHandled,
    }
    if (this.lastError) status.lastError = this.lastError
    return status
  }

  setCredentials(input: { channel?: string; username?: string; token?: string }) {
    const previousChannel = this.channel
    const previousUser = this.username
    const previousToken = this.token
    if (input.channel !== undefined) this.channel = normalizeChannel(input.channel)
    if (input.username !== undefined) this.username = normalizeChannel(input.username)
    if (input.token !== undefined) this.token = normalizeTwitchToken(input.token)
    if (
      this.channel !== previousChannel ||
      this.username !== previousUser ||
      this.token !== previousToken
    ) {
      this.disconnectSocket()
      if (this.wanted || this.configured) {
        this.wanted = true
        this.scheduleReconnect(300)
      }
    }
  }

  start() {
    this.wanted = true
    if (!this.configured) {
      if (process.env.TWITCH_CHAT_REQUIRED !== 'false') {
        console.log('[chat] Twitch-Chat nicht konfiguriert (TWITCH_CHANNEL, TWITCH_BOT_USERNAME, TWITCH_BOT_OAUTH_TOKEN)')
      }
      return
    }
    this.connect()
  }

  stop() {
    this.wanted = false
    this.clearReconnect()
    if (this.flushTimer) {
      clearTimeout(this.flushTimer)
      this.flushTimer = null
    }
    this.disconnectSocket()
    this.connected = false
    this.joined = false
    this.emitStatus()
  }

  sendMessage(message: string, options: { dropIfOffline?: boolean } = {}): boolean {
    const clean = sanitizeChatMessage(message)
    if (!clean || !this.configured) return false
    if (options.dropIfOffline && !this.isConnected) return false
    this.queue.push(clean)
    if (this.queue.length > 40) this.queue.splice(0, this.queue.length - 40)
    this.flushQueue()
    return true
  }

  private connect() {
    if (!this.configured || !this.wanted || this.socket) return
    this.buffer = ''
    this.readyNotified = false
    const socket = connect(
      { host: 'irc.chat.twitch.tv', port: 6697, servername: 'irc.chat.twitch.tv' },
      () => {
        if (this.socket !== socket) return
        socket.write('CAP REQ :twitch.tv/tags twitch.tv/commands\r\n')
        socket.write(`PASS oauth:${this.token}\r\n`)
        socket.write(`NICK ${this.username}\r\n`)
        socket.write(`JOIN #${this.channel}\r\n`)
        this.connected = true
        this.lastError = undefined
        socket.setTimeout(0)
        this.emitStatus()
      },
    )
    this.socket = socket
    socket.setEncoding('utf8')
    socket.setKeepAlive(true, 30_000)
    socket.setTimeout(15_000, () => {
      if (!this.connected) socket.destroy(new Error('Twitch-Chat Verbindungs-Timeout'))
    })
    socket.on('data', (chunk) => this.handleData(String(chunk)))
    socket.on('error', (error) => {
      if (this.socket !== socket) return
      this.lastError = error.message
      this.emitStatus()
    })
    socket.on('close', () => this.handleSocketClose(socket))
  }

  private handleSocketClose(socket: TLSSocket) {
    if (this.socket !== socket) return
    this.socket = null
    this.connected = false
    this.joined = false
    this.readyNotified = false
    this.emitStatus()
    if (this.wanted) {
      this.lastError = this.lastError ?? 'Twitch-Chat Verbindung getrennt'
      this.scheduleReconnect()
    }
  }

  private disconnectSocket() {
    const socket = this.socket
    this.socket = null
    this.connected = false
    this.joined = false
    this.readyNotified = false
    if (socket) {
      try {
        socket.removeAllListeners()
        socket.destroy()
      } catch {
        // ignore
      }
    }
  }

  private scheduleReconnect(delayOverride?: number) {
    if (!this.wanted || !this.configured || this.reconnectTimer) return
    const delay = delayOverride ?? Math.min(30_000, 1500 * 2 ** Math.min(5, this.reconnectAttempts))
    this.reconnectAttempts += 1
    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null
      this.connect()
    }, delay)
    this.reconnectTimer.unref?.()
  }

  private clearReconnect() {
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer)
      this.reconnectTimer = null
    }
  }

  private handleData(chunk: string) {
    this.buffer += chunk
    const lines = this.buffer.split(/\r?\n/)
    this.buffer = lines.pop() ?? ''
    for (const line of lines) {
      if (!line) continue
      const message = parseIrcLine(line)
      if (!message) continue
      if (message.command === 'PING') {
        this.socket?.write(`PONG :${message.trailing || 'tmi.twitch.tv'}\r\n`)
        continue
      }
      if (message.command === 'RECONNECT') {
        this.socket?.destroy()
        continue
      }
      if (message.command === 'JOIN') {
        const joinedChannel = normalizeChannel(message.params[0] ?? message.trailing)
        if (joinedChannel === this.channel) {
          this.joined = true
          this.connected = true
          this.lastError = undefined
          this.reconnectAttempts = 0
          this.emitStatus()
          if (!this.readyNotified) {
            this.readyNotified = true
            this.onReady?.()
          }
          this.flushQueue()
        }
        continue
      }
      if (message.command === 'NOTICE') {
        if (message.trailing) this.lastError = `Twitch-Chat: ${message.trailing}`
        this.emitStatus()
        continue
      }
      if (message.command === 'PRIVMSG') {
        this.handlePrivmsg(message)
      }
    }
  }

  private handlePrivmsg(message: IrcMessage) {
    const channel = normalizeChannel(message.params[0])
    if (channel !== this.channel) return
    const login = (message.tags.login || message.nick || '').toLowerCase()
    if (login === this.username.toLowerCase()) return
    const displayName = message.tags['display-name'] || message.nick || login || 'Chatter'
    const text = message.trailing.trim()
    if (text) {
      try {
        this.onMessage?.({ name: displayName, text })
      } catch {
        // chat overlay listener must never break command handling
      }
    }
    const command = parseChatCommand(message.trailing)
    if (!command) return
    void this.handleCommand(command, displayName)
  }

  private async handleCommand(command: ChatCommand, displayName: string) {
    const name = command.command
    const reply = (text: string) => {
      this.sendMessage(`@${displayName}: ${text}`)
    }
    this.commandsHandled += 1

    if (name === 'sr' || name === 'songrequest') {
      const url = command.args[0]?.trim() ?? ''
      if (!url) {
        reply('Nutzung: !sr <YouTube-Link>')
        this.emitStatus()
        return
      }
      if (!this.onSongRequest) {
        reply('Songwünsche sind gerade nicht verfügbar.')
        this.emitStatus()
        return
      }
      try {
        const result = await this.onSongRequest({
          url,
          requestedBy: displayName.slice(0, 40),
        })
        reply(result.message)
      } catch {
        reply('Songwunsch konnte nicht verarbeitet werden.')
      }
      this.emitStatus()
      return
    }

    if (name === 'queue' || name === 'q') {
      const summary = this.getQueueSummary?.()
      if (!summary || (!summary.playing && summary.upcoming.length === 0)) {
        reply('Die Song-Queue ist leer. Nutze !sr <YouTube-Link>.')
      } else {
        const playing = summary.playing
          ? `Aktuell: ${summary.playing.title} (von ${summary.playing.requestedBy})`
          : 'Aktuell: nichts'
        const upcoming = summary.upcoming
          .slice(0, 3)
          .map((song, index) => `${index + 1}. ${song.title}`)
          .join(' · ')
        reply(upcoming ? `${playing} | Als Nächstes: ${upcoming}` : playing)
      }
      this.emitStatus()
      return
    }

    if (name === 'arena' || name === 'live') {
      reply(`Arena live: ${this.publicUrl}/live`)
      this.emitStatus()
      return
    }

    if (name === 'lobby') {
      reply(`Lobby: ${this.publicUrl}/lobby`)
      this.emitStatus()
      return
    }

    if (name === 'help' || name === 'commands') {
      reply('Befehle: !sr <YouTube-Link>, !queue, !arena, !lobby')
      this.emitStatus()
      return
    }

    // Not a known command; don't count or answer.
    this.commandsHandled = Math.max(0, this.commandsHandled - 1)
  }

  private flushQueue() {
    if (this.flushTimer || !this.connected || !this.joined || !this.socket) return
    const next = this.queue.shift()
    if (!next) return
    try {
      this.socket.write(`PRIVMSG #${this.channel} :${next}\r\n`)
      this.messagesSent += 1
      this.emitStatus()
    } catch (error) {
      this.lastError = error instanceof Error ? error.message : 'Chat senden fehlgeschlagen'
      this.queue.unshift(next)
      this.emitStatus()
      return
    }
    if (this.queue.length > 0) {
      this.flushTimer = setTimeout(() => {
        this.flushTimer = null
        this.flushQueue()
      }, this.minSendIntervalMs)
      this.flushTimer.unref?.()
    }
  }

  private emitStatus() {
    try {
      this.onStatusChange?.(this.getStatus())
    } catch {
      // status listener must never break chat
    }
  }
}
