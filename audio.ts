import { spawn } from 'node:child_process'
import type { ChildProcess } from 'node:child_process'
import { accessSync, constants, mkdirSync, readdirSync, rmSync } from 'node:fs'
import { createServer } from 'node:net'
import type { Server, Socket } from 'node:net'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { randomUUID } from 'node:crypto'
import type { AudioStatus, Song } from './src/types.ts'

export interface AudioServiceOptions {
  getCurrentSong?: () => Song | null
  onSongFinished?: (songId: string) => void
  ytDlpBin?: string
  ffmpegBin?: string
  sampleRate?: number
  channels?: number
  log?: (message: string) => void
}

function isExecutable(file: string) {
  try {
    accessSync(file, constants.X_OK)
    return true
  } catch {
    return false
  }
}

function findOnPath(command: string): string | null {
  if (command.includes('/') || command.includes('\\')) {
    return isExecutable(command) ? command : null
  }
  for (const dir of (process.env.PATH ?? '').split(path.delimiter).filter(Boolean)) {
    const candidate = path.join(dir, command)
    if (isExecutable(candidate)) return candidate
  }
  return null
}

function killChild(child: ChildProcess | null) {
  if (!child) return
  try {
    if (child.exitCode === null) child.kill('SIGTERM')
  } catch {
    // already gone
  }
  const force = setTimeout(() => {
    try {
      if (child.exitCode === null) child.kill('SIGKILL')
    } catch {
      // ignore
    }
  }, 1500)
  force.unref?.()
}

/**
 * Server-side music audio bridge.
 *
 * The stream Chromium instance is intentionally muted (it only renders the
 * video page). This service resolves the currently playing YouTube request
 * with yt-dlp, decodes it with FFmpeg to raw PCM and exposes the PCM on a
 * local TCP stream. The stream FFmpeg reads that stream as its audio input.
 * When no song is playing (or a request is still resolving), continuous
 * silence keeps the RTMP audio track alive.
 */
export class AudioService {
  private readonly getCurrentSong?: () => Song | null
  private readonly onSongFinished?: (songId: string) => void
  private readonly ytDlpBin: string
  private readonly ffmpegBin: string
  private ytDlpPath: string | null
  private ffmpegPath: string | null
  private readonly sampleRate: number
  private readonly channels: number
  private readonly log: (message: string) => void
  private server: Server | null = null
  private url: string | null = null
  private clients = new Set<Socket>()
  private pollTimer: ReturnType<typeof setInterval> | null = null
  private silenceTimer: ReturnType<typeof setInterval> | null = null
  private silenceChunk: Buffer
  private resolver: ChildProcess | null = null
  private decoder: ChildProcess | null = null
  private tempDir: string | null = null
  private desiredSong: Song | null = null
  private desiredSongId: string | null = null
  private failedSongId: string | null = null
  private failedAt = 0
  private completedSongId: string | null = null
  private generation = 0
  private state: AudioStatus['state'] = 'idle'
  private lastError: string | undefined

  constructor(options: AudioServiceOptions = {}) {
    this.getCurrentSong = options.getCurrentSong
    this.onSongFinished = options.onSongFinished
    this.ytDlpBin = options.ytDlpBin || process.env.YTDLP_BIN || 'yt-dlp'
    this.ffmpegBin = options.ffmpegBin || process.env.AUDIO_FFMPEG_BIN || process.env.FFMPEG_BIN || 'ffmpeg'
    this.ytDlpPath = findOnPath(this.ytDlpBin) ?? findOnPath('yt-dlp') ?? findOnPath('youtube-dl')
    this.ffmpegPath = findOnPath(this.ffmpegBin) ?? findOnPath('ffmpeg')
    this.sampleRate = Math.max(8000, Math.min(96000, Math.round(options.sampleRate ?? 44100)))
    this.channels = Math.max(1, Math.min(2, Math.round(options.channels ?? 2)))
    this.log = options.log ?? ((message) => console.log(`[audio] ${message}`))
    const bytesPerSecond = this.sampleRate * this.channels * 2
    this.silenceChunk = Buffer.alloc(Math.max(2, Math.round(bytesPerSecond / 10)))
  }

  get streamUrl(): string | null {
    return this.url
  }

  retry() {
    this.failedSongId = null
    this.failedAt = 0
    this.completedSongId = null
    this.lastError = undefined
    this.state = this.desiredSong ? 'resolving' : 'idle'
    this.sync()
  }

  playTestTone(durationSeconds = 2): { ok: boolean; message: string } {
    const ffmpeg = this.ffmpegPath ?? findOnPath(this.ffmpegBin) ?? findOnPath('ffmpeg')
    if (!ffmpeg) {
      this.lastError = 'FFmpeg fehlt – Testton kann nicht erzeugt werden.'
      return { ok: false, message: this.lastError }
    }
    this.ffmpegPath = ffmpeg
    if (this.clients.size === 0) {
      return {
        ok: false,
        message: 'Kein Stream-Audio-Client verbunden – bitte zuerst den Stream starten.',
      }
    }
    if (this.decoder || this.resolver) {
      return { ok: false, message: 'Audio ist gerade beschäftigt – bitte kurz warten.' }
    }
    const duration = Math.max(1, Math.min(10, Math.round(durationSeconds)))
    this.stopSilence()
    const generation = this.generation
    this.state = 'playing'
    this.lastError = undefined
    const tone = spawn(
      ffmpeg,
      [
        '-hide_banner',
        '-loglevel',
        'warning',
        '-nostdin',
        '-re',
        '-f',
        'lavfi',
        '-i',
        `sine=frequency=660:sample_rate=${this.sampleRate}:duration=${duration}`,
        '-f',
        's16le',
        '-acodec',
        'pcm_s16le',
        '-ar',
        String(this.sampleRate),
        '-ac',
        String(this.channels),
        'pipe:1',
      ],
      { stdio: ['ignore', 'pipe', 'pipe'] },
    )
    this.decoder = tone
    let stderr = ''
    tone.stdout?.on('data', (chunk: Buffer) => {
      if (generation !== this.generation) return
      this.writeToClients(chunk)
    })
    tone.stderr?.on('data', (chunk) => {
      stderr = `${stderr}${String(chunk)}`.slice(-500)
    })
    tone.once('error', (error) => {
      if (generation !== this.generation) return
      this.decoder = null
      this.lastError = `Testton: ${error.message}`
      this.state = 'error'
      this.startSilence()
    })
    tone.once('close', (code, signal) => {
      if (generation !== this.generation) return
      this.decoder = null
      if (code === 0) {
        this.state = 'idle'
        this.lastError = undefined
      } else {
        const detail = stderr.trim().split(/\r?\n/).filter(Boolean).at(-1)
        this.lastError = `Testton fehlgeschlagen (${code ?? signal ?? 'unbekannt'})${
          detail ? `: ${detail}` : ''
        }`
        this.state = 'error'
      }
      this.startSilence()
    })
    return { ok: true, message: `Testton (${duration}s) wird in den Stream gesendet.` }
  }

  getStatus(): AudioStatus {
    return {
      available: Boolean(this.url),
      url: this.url ?? undefined,
      clients: this.clients.size,
      state: this.state,
      songId: this.desiredSong?.id,
      songTitle: this.desiredSong?.title,
      lastError: this.lastError,
      ytDlpAvailable: Boolean(this.ytDlpPath),
      ffmpegAvailable: Boolean(this.ffmpegPath),
    }
  }

  async start(): Promise<string> {
    if (this.url) return this.url
    await new Promise<void>((resolve, reject) => {
      const server = createServer((socket) => this.handleClient(socket))
      this.server = server
      server.once('error', reject)
      server.listen(0, '127.0.0.1', () => {
        server.off('error', reject)
        const address = server.address()
        if (!address || typeof address === 'string') {
          reject(new Error('Audio-Server konnte keinen Port binden'))
          return
        }
        this.url = `tcp://127.0.0.1:${address.port}`
        resolve()
      })
    })
    this.pollTimer = setInterval(() => this.sync(), 750)
    this.pollTimer.unref?.()
    this.sync()
    return this.url
  }

  close() {
    if (this.pollTimer) clearInterval(this.pollTimer)
    this.pollTimer = null
    this.stopSilence()
    this.resetPlayback()
    for (const socket of this.clients) socket.destroy()
    this.clients.clear()
    this.server?.close()
    this.server = null
    this.url = null
    this.state = 'idle'
  }

  private handleClient(socket: Socket) {
    socket.setNoDelay(true)
    this.clients.add(socket)
    const cleanup = () => {
      this.clients.delete(socket)
      if (this.clients.size === 0) {
        this.resetPlayback()
        this.stopSilence()
        this.state = 'idle'
      }
    }
    socket.on('close', cleanup)
    socket.on('error', cleanup)
    this.sync()
  }

  private sync() {
    const next = this.getCurrentSong?.() ?? null
    const nextId = next?.id ?? null
    if (nextId !== this.desiredSongId) {
      this.desiredSong = next
      this.desiredSongId = nextId
      this.failedSongId = null
      this.failedAt = 0
      this.completedSongId = null
      this.lastError = undefined
      this.resetPlayback()
      this.state = next ? 'resolving' : 'idle'
    }

    if (this.clients.size === 0) {
      if (this.resolver || this.decoder) {
        this.resetPlayback()
      }
      this.stopSilence()
      if (this.state !== 'error') this.state = 'idle'
      return
    }

    const song = this.desiredSong
    if (!song) {
      this.startSilence()
      return
    }
    if (this.completedSongId === song.id) {
      this.startSilence()
      return
    }
    if (this.failedSongId === song.id) {
      if (Date.now() - this.failedAt < 20_000) {
        this.startSilence()
        return
      }
      // Transient yt-dlp/network errors get another chance while the song is current.
      this.failedSongId = null
      this.failedAt = 0
    }
    if (!this.resolver && !this.decoder) {
      void this.resolveAndPlay(song)
    }
  }

  private async resolveAndPlay(song: Song) {
    this.resetPlayback()
    const generation = this.generation
    const ytdlp = this.ytDlpPath ?? findOnPath(this.ytDlpBin) ?? findOnPath('yt-dlp') ?? findOnPath('youtube-dl')
    if (!ytdlp) {
      this.fail(generation, 'yt-dlp fehlt – Songaudio kann nicht geladen werden.')
      return
    }
    this.ytDlpPath = ytdlp
    const ffmpeg = this.ffmpegPath ?? findOnPath(this.ffmpegBin) ?? findOnPath('ffmpeg')
    if (!ffmpeg) {
      this.fail(generation, 'FFmpeg fehlt – Songaudio kann nicht dekodiert werden.')
      return
    }
    this.ffmpegPath = ffmpeg

    this.state = 'resolving'
    this.lastError = undefined
    this.startSilence()
    const tempDir = path.join(tmpdir(), `twitch-audio-${process.pid}-${randomUUID()}`)
    try {
      mkdirSync(tempDir, { recursive: true })
    } catch (error) {
      this.fail(generation, error instanceof Error ? error.message : 'Temp-Ordner nicht verfügbar')
      return
    }
    this.tempDir = tempDir
    this.log(`lade Audio für "${song.title}"`)

    let stderr = ''
    const resolver = spawn(
      ytdlp,
      [
        '-f',
        'bestaudio/best',
        '--no-playlist',
        '--no-warnings',
        '--no-progress',
        '--socket-timeout',
        '20',
        '--retries',
        '3',
        '-o',
        path.join(tempDir, 'audio.%(ext)s'),
        song.url,
      ],
      { stdio: ['ignore', 'ignore', 'pipe'] },
    )
    this.resolver = resolver
    const timeout = setTimeout(() => {
      if (generation === this.generation && this.resolver === resolver) {
        this.fail(generation, 'Zeitüberschreitung beim Laden des Songs.')
      }
    }, 90_000)
    timeout.unref?.()
    resolver.stderr?.on('data', (chunk) => {
      stderr = `${stderr}${String(chunk)}`.slice(-600)
    })
    resolver.once('error', (error) => {
      clearTimeout(timeout)
      this.fail(generation, `yt-dlp: ${error.message}`)
    })
    resolver.once('close', (code) => {
      clearTimeout(timeout)
      if (generation !== this.generation) return
      this.resolver = null
      if (code !== 0) {
        const detail = stderr.trim().split(/\r?\n/).filter(Boolean).at(-1)
        this.fail(generation, `Song konnte nicht geladen werden${detail ? `: ${detail}` : '.'}`)
        return
      }
      const file = this.findDownloadedFile(tempDir)
      if (!file) {
        this.fail(generation, 'yt-dlp hat keine Audiodatei erzeugt.')
        return
      }
      this.startDecoder(generation, song, file, ffmpeg)
    })
  }

  private findDownloadedFile(dir: string): string | null {
    try {
      const entries = readdirSync(dir)
        .filter((name) => !name.endsWith('.part') && !name.endsWith('.ytdl'))
        .sort()
      return entries.length > 0 ? path.join(dir, entries[0]) : null
    } catch {
      return null
    }
  }

  private startDecoder(generation: number, song: Song, file: string, ffmpeg: string) {
    if (generation !== this.generation) return
    this.resolver = null
    this.stopSilence()
    this.state = 'playing'
    this.log(`spielt "${song.title}" im Stream-Audio`)
    const decoder = spawn(
      ffmpeg,
      [
        '-hide_banner',
        '-loglevel',
        'warning',
        '-nostdin',
        '-re',
        '-i',
        file,
        '-vn',
        '-f',
        's16le',
        '-acodec',
        'pcm_s16le',
        '-ar',
        String(this.sampleRate),
        '-ac',
        String(this.channels),
        'pipe:1',
      ],
      { stdio: ['ignore', 'pipe', 'pipe'] },
    )
    this.decoder = decoder
    decoder.stdout?.on('data', (chunk: Buffer) => {
      if (generation !== this.generation) return
      this.writeToClients(chunk)
    })
    let stderr = ''
    decoder.stderr?.on('data', (chunk) => {
      stderr = `${stderr}${String(chunk)}`.slice(-500)
    })
    decoder.once('error', (error) => {
      this.fail(generation, `FFmpeg-Audio: ${error.message}`)
    })
    decoder.once('close', (code, signal) => {
      if (generation !== this.generation) return
      this.decoder = null
      this.cleanupTemp()
      if (code === 0) {
        this.stopSilence()
        this.state = 'idle'
        this.completedSongId = song.id
        this.startSilence()
        try {
          this.onSongFinished?.(song.id)
        } catch (error) {
          this.log(`Song-Ende-Callback fehlgeschlagen: ${error instanceof Error ? error.message : error}`)
        }
        return
      }
      const detail = stderr.trim().split(/\r?\n/).filter(Boolean).at(-1)
      this.fail(
        generation,
        `Audio-Dekodierung fehlgeschlagen (${code ?? signal ?? 'unbekannt'})${
          detail ? `: ${detail}` : ''
        }`,
      )
    })
  }

  private writeToClients(chunk: Buffer) {
    for (const socket of this.clients) {
      if (socket.destroyed || !socket.writable) {
        this.clients.delete(socket)
        continue
      }
      try {
        socket.write(chunk)
      } catch {
        this.clients.delete(socket)
        try {
          socket.destroy()
        } catch {
          // ignore
        }
      }
    }
  }

  private startSilence() {
    if (this.silenceTimer) return
    this.silenceTimer = setInterval(() => {
      if (this.decoder || this.clients.size === 0) return
      this.writeToClients(this.silenceChunk)
    }, 100)
    this.silenceTimer.unref?.()
  }

  private stopSilence() {
    if (!this.silenceTimer) return
    clearInterval(this.silenceTimer)
    this.silenceTimer = null
  }

  private fail(generation: number, message: string) {
    if (generation !== this.generation) return
    this.lastError = message
    this.failedSongId = this.desiredSong?.id ?? null
    this.failedAt = Date.now()
    this.resetPlayback()
    this.state = 'error'
    this.log(message)
    if (this.clients.size > 0) this.startSilence()
  }

  private resetPlayback() {
    this.generation += 1
    const resolver = this.resolver
    const decoder = this.decoder
    this.resolver = null
    this.decoder = null
    killChild(resolver)
    killChild(decoder)
    this.cleanupTemp()
  }

  private cleanupTemp() {
    if (!this.tempDir) return
    const dir = this.tempDir
    this.tempDir = null
    try {
      rmSync(dir, { recursive: true, force: true })
    } catch {
      // best effort
    }
  }
}
