import { spawn } from 'node:child_process'
import type { ChildProcess } from 'node:child_process'
import { accessSync, constants, existsSync, mkdirSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import type { StreamState, StreamStatus } from './src/types.ts'

export interface TwitchStreamerOptions {
  streamKey?: string
  pageUrl: string
  width?: number
  height?: number
  fps?: number
  bitrate?: string
  preset?: string
  display?: string
  rtmpUrl?: string
  x11SocketDir?: string
  ffmpegBin?: string
  xvfbBin?: string
  chromiumBin?: string
  audioUrl?: string
  warmupMs?: number
  onStatusChange?: (status: StreamStatus) => void
}

interface ResolvedBinaries {
  ffmpeg: string | null
  xvfb: string | null
  chromium: string | null
}

function isExecutable(file: string) {
  try {
    accessSync(file, constants.X_OK)
    return true
  } catch {
    return false
  }
}

function findExecutable(candidates: string[]): string | null {
  const pathEntries = (process.env.PATH ?? '').split(path.delimiter).filter(Boolean)
  for (const candidate of candidates) {
    if (!candidate) continue
    if (candidate.includes('/') || candidate.includes('\\')) {
      if (isExecutable(candidate)) return candidate
      continue
    }
    for (const dir of pathEntries) {
      const full = path.join(dir, candidate)
      if (isExecutable(full)) return full
    }
  }
  return null
}

function sleep(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

function parseDisplayNumber(display: string): number {
  const match = /^:(\d+)/.exec(display)
  return match ? Number(match[1]) : 99
}

function bitrateToKilobits(value: string): number {
  const match = /^(\d+(?:\.\d+)?)\s*([km])?/i.exec(value.trim())
  if (!match) return 2500
  const amount = Number(match[1])
  if (!Number.isFinite(amount) || amount <= 0) return 2500
  const unit = (match[2] ?? 'k').toLowerCase()
  return unit === 'm' ? amount * 1000 : amount
}

function finiteNumber(value: number | undefined, fallback: number, min: number, max: number) {
  if (value === undefined || !Number.isFinite(value)) return fallback
  return Math.max(min, Math.min(max, Math.floor(value)))
}

/**
 * Server-side RTMP publisher.
 *
 * Spawns a virtual X display + Chromium kiosk rendering /live and pipes the
 * captured screen with silent audio into FFmpeg, which publishes H.264/AAC FLV
 * to Twitch. The pipeline is supervised and restarted automatically until the
 * user stops it, independent of any viewer device or browser tab.
 */
export class TwitchStreamer {
  private readonly streamKey: string
  private readonly pageUrl: string
  private readonly width: number
  private readonly height: number
  private readonly fps: number
  private readonly bitrate: string
  private readonly preset: string
  private readonly display: string
  private readonly rtmpUrl: string
  private readonly x11SocketDir: string
  private readonly audioUrl?: string
  private readonly warmupMs: number
  private readonly onStatusChange?: (status: StreamStatus) => void
  private readonly explicitBins: { ffmpeg?: string; xvfb?: string; chromium?: string }
  private binaries: ResolvedBinaries

  private desired = false
  private state: StreamState = 'stopped'
  private generation = 0
  private xvfb: ChildProcess | null = null
  private chromium: ChildProcess | null = null
  private ffmpeg: ChildProcess | null = null
  private restartTimer: ReturnType<typeof setTimeout> | null = null
  private startedAt: number | undefined
  private restarts = 0
  private failureStreak = 0
  private lastError: string | undefined
  private profileDir: string | undefined
  private restarting = false

  constructor(options: TwitchStreamerOptions) {
    this.streamKey = (options.streamKey ?? '').trim()
    this.pageUrl = options.pageUrl
    this.width = finiteNumber(options.width, 1280, 640, 3840)
    this.height = finiteNumber(options.height, 720, 360, 2160)
    this.fps = finiteNumber(options.fps, 30, 10, 60)
    this.bitrate = options.bitrate ?? '3500k'
    this.preset = options.preset ?? 'veryfast'
    this.display = options.display ?? ':99'
    this.rtmpUrl = options.rtmpUrl ?? 'rtmp://live.twitch.tv/app'
    this.x11SocketDir = options.x11SocketDir ?? '/tmp/.X11-unix'
    this.audioUrl = options.audioUrl?.trim() || undefined
    this.warmupMs = Math.max(300, options.warmupMs ?? 2500)
    this.onStatusChange = options.onStatusChange
    this.explicitBins = {
      ffmpeg: options.ffmpegBin,
      xvfb: options.xvfbBin,
      chromium: options.chromiumBin,
    }
    this.binaries = this.resolveBinaries()
    const missing = this.missingBinaries(this.binaries)
    this.state = !this.configured
      ? 'not_configured'
      : missing.length === 0
        ? 'stopped'
        : 'unavailable'
    if (this.state === 'unavailable') {
      this.lastError = `Stream-Werkzeuge fehlen: ${missing.join(', ')}`
    }
  }

  get configured() {
    return Boolean(this.streamKey)
  }

  get available() {
    return Boolean(this.binaries.ffmpeg && this.binaries.xvfb && this.binaries.chromium)
  }

  getStatus(): StreamStatus {
    const binaries = this.binaries
    const missing = this.missingBinaries(binaries)
    const status: StreamStatus = {
      configured: this.configured,
      available: Boolean(binaries.ffmpeg && binaries.xvfb && binaries.chromium),
      live: this.state === 'live',
      state: this.state,
      autostart: process.env.AUTO_STREAM === 'true',
      restarts: this.restarts,
      resolution: `${this.width}x${this.height}`,
      fps: this.fps,
      bitrate: this.bitrate,
      pageUrl: this.pageUrl,
      missing,
    }
    if (this.startedAt) {
      status.startedAt = this.startedAt
      status.uptimeSeconds = Math.max(0, Math.round((Date.now() - this.startedAt) / 1000))
    }
    if (this.lastError) status.lastError = this.lastError
    return status
  }

  isLive() {
    return this.state === 'live'
  }

  start(): StreamStatus {
    if (!this.configured) {
      this.desired = false
      this.state = 'not_configured'
      return this.getStatus()
    }
    if (this.desired && ['starting', 'live', 'reconnecting'].includes(this.state)) {
      return this.getStatus()
    }
    const bins = this.binaries
    const missing = this.missingBinaries(bins)
    if (missing.length > 0) {
      this.desired = false
      this.state = 'unavailable'
      this.lastError = `Stream-Werkzeuge fehlen: ${missing.join(', ')}`
      this.emit()
      return this.getStatus()
    }
    this.desired = true
    this.restarts = 0
    this.failureStreak = 0
    this.lastError = undefined
    this.startedAt = Date.now()
    void this.launchPipeline()
    return this.getStatus()
  }

  async stop(): Promise<StreamStatus> {
    this.desired = false
    this.generation += 1
    this.clearRestart()
    const children = [this.ffmpeg, this.chromium, this.xvfb].filter(
      (child): child is ChildProcess => Boolean(child),
    )
    this.ffmpeg = null
    this.chromium = null
    this.xvfb = null
    for (const child of children) {
      try {
        if (child.exitCode === null) child.kill('SIGTERM')
      } catch {
        // process may already be gone
      }
    }
    if (children.length > 0) {
      await Promise.race([this.waitForAllExit(children), sleep(1200)])
      for (const child of children) {
        try {
          if (child.exitCode === null) child.kill('SIGKILL')
        } catch {
          // ignore
        }
      }
    }
    this.cleanupProfile()
    this.startedAt = undefined
    this.state = this.configured ? (this.available ? 'stopped' : 'unavailable') : 'not_configured'
    this.emit()
    return this.getStatus()
  }

  private waitForAllExit(children: ChildProcess[]) {
    return Promise.all(
      children.map(
        (child) =>
          new Promise<void>((resolve) => {
            if (child.exitCode !== null) return resolve()
            child.once('exit', () => resolve())
            const timer = setTimeout(resolve, 1500)
            timer.unref?.()
          }),
      ),
    )
  }

  private resolveBinaries(): ResolvedBinaries {
    const ffmpegOverride = this.explicitBins.ffmpeg || process.env.FFMPEG_BIN
    const xvfbOverride = this.explicitBins.xvfb || process.env.XVFB_BIN
    const chromiumOverride = this.explicitBins.chromium || process.env.CHROMIUM_BIN
    return {
      ffmpeg: findExecutable(ffmpegOverride ? [ffmpegOverride] : ['ffmpeg']),
      xvfb: findExecutable(xvfbOverride ? [xvfbOverride] : ['Xvfb']),
      chromium: findExecutable(
        chromiumOverride
          ? [chromiumOverride]
          : ['chromium', 'chromium-browser', 'google-chrome', 'google-chrome-stable', 'chrome'],
      ),
    }
  }

  private missingBinaries(bins: ResolvedBinaries = this.resolveBinaries()): string[] {
    const missing: string[] = []
    if (!bins.ffmpeg) missing.push('ffmpeg')
    if (!bins.xvfb) missing.push('Xvfb')
    if (!bins.chromium) missing.push('Chromium')
    return missing
  }

  private async launchPipeline() {
    if (!this.desired) return
    const generation = ++this.generation
    const binaries = this.binaries
    const missing = this.missingBinaries(binaries)
    if (missing.length > 0 || !binaries.ffmpeg || !binaries.xvfb || !binaries.chromium) {
      this.state = this.configured ? 'unavailable' : 'not_configured'
      this.lastError = `Stream-Werkzeuge fehlen: ${missing.join(', ')}`
      this.emit()
      return
    }

    this.state = 'starting'
    this.emit()

    try {
      const displayNumber = parseDisplayNumber(this.display)
      const xvfb = spawn(
        binaries.xvfb,
        ['-screen', '0', `${this.width}x${this.height}x24`, '-nolisten', 'tcp', '-ac', this.display],
        { stdio: ['ignore', 'ignore', 'pipe'] },
      )
      this.xvfb = xvfb
      this.attachStderr(xvfb, 'Xvfb', false)
      xvfb.once('error', (error) =>
        this.handlePipelineEnd(generation, `Xvfb-Fehler: ${error.message}`),
      )
      xvfb.once('exit', (code, signal) =>
        this.handlePipelineEnd(generation, `Xvfb beendet (${code ?? signal ?? 'unbekannt'})`),
      )

      const xSocket = path.join(this.x11SocketDir, `X${displayNumber}`)
      const waitUntil = Date.now() + 6000
      while (Date.now() < waitUntil) {
        if (xvfb.exitCode !== null) throw new Error('Xvfb konnte nicht gestartet werden')
        if (existsSync(xSocket)) break
        await sleep(120)
      }
      if (!existsSync(xSocket) && xvfb.exitCode === null) {
        // Some containers mount X11 sockets elsewhere; give Xvfb a last grace period.
        await sleep(500)
      }
      if (!this.desired || generation !== this.generation) return
      if (xvfb.exitCode !== null) throw new Error('Xvfb wurde vorzeitig beendet')

      this.profileDir = path.join(tmpdir(), `twitch-studio-chrome-${process.pid}-${generation}`)
      try {
        mkdirSync(this.profileDir, { recursive: true })
      } catch {
        this.profileDir = undefined
      }
      const chromiumArgs = [
        '--no-sandbox',
        '--disable-dev-shm-usage',
        '--disable-gpu',
        '--no-first-run',
        '--no-default-browser-check',
        '--disable-extensions',
        '--disable-component-update',
        '--disable-default-apps',
        '--disable-background-networking',
        '--disable-sync',
        '--disable-popup-blocking',
        '--hide-scrollbars',
        '--mute-audio',
        '--force-color-profile=srgb',
        '--force-device-scale-factor=1',
        '--autoplay-policy=no-user-gesture-required',
        '--disable-background-timer-throttling',
        '--disable-renderer-backgrounding',
        '--disable-backgrounding-occluded-windows',
        '--kiosk',
        `--window-size=${this.width},${this.height}`,
        '--window-position=0,0',
        ...(this.profileDir ? [`--user-data-dir=${this.profileDir}`] : []),
        `--app=${this.pageUrl}`,
      ]
      const chromium = spawn(binaries.chromium, chromiumArgs, {
        stdio: ['ignore', 'ignore', 'pipe'],
        env: { ...process.env, DISPLAY: this.display },
      })
      this.chromium = chromium
      this.attachStderr(chromium, 'Chromium', false)
      chromium.once('error', (error) =>
        this.handlePipelineEnd(generation, `Chromium-Fehler: ${error.message}`),
      )
      chromium.once('exit', (code, signal) =>
        this.handlePipelineEnd(generation, `Chromium beendet (${code ?? signal ?? 'unbekannt'})`),
      )

      await sleep(this.warmupMs)
      if (!this.desired || generation !== this.generation) return
      if (chromium.exitCode !== null) throw new Error('Chromium wurde vorzeitig beendet')

      const target = `${this.rtmpUrl.replace(/\/+$/, '')}/${this.streamKey.replace(/^\/+/, '')}`
      const audioInputArgs = this.audioUrl
        ? ['-f', 's16le', '-ar', '44100', '-ac', '2', '-i', this.audioUrl]
        : ['-f', 'lavfi', '-i', 'anullsrc=channel_layout=stereo:sample_rate=44100']
      const ffmpegArgs = [
        '-hide_banner',
        '-loglevel',
        'warning',
        '-nostdin',
        '-f',
        'x11grab',
        '-draw_mouse',
        '0',
        '-framerate',
        String(this.fps),
        '-video_size',
        `${this.width}x${this.height}`,
        '-i',
        `${this.display}.0+0,0`,
        ...audioInputArgs,
        '-map',
        '0:v:0',
        '-map',
        '1:a:0',
        '-c:v',
        'libx264',
        '-preset',
        this.preset,
        '-tune',
        'zerolatency',
        '-pix_fmt',
        'yuv420p',
        '-b:v',
        this.bitrate,
        '-maxrate',
        this.bitrate,
        '-bufsize',
        `${Math.max(1000, Math.round(bitrateToKilobits(this.bitrate) * 2))}k`,
        '-g',
        String(this.fps * 2),
        '-keyint_min',
        String(this.fps),
        '-c:a',
        'aac',
        '-b:a',
        '128k',
        '-ar',
        '44100',
        '-f',
        'flv',
        target,
      ]
      const ffmpeg = spawn(binaries.ffmpeg, ffmpegArgs, { stdio: ['ignore', 'ignore', 'pipe'] })
      this.ffmpeg = ffmpeg
      this.attachStderr(ffmpeg, 'FFmpeg', true)
      ffmpeg.once('error', (error) =>
        this.handlePipelineEnd(generation, `FFmpeg-Fehler: ${error.message}`),
      )
      ffmpeg.once('exit', (code, signal) =>
        this.handlePipelineEnd(generation, `FFmpeg beendet (${code ?? signal ?? 'unbekannt'})`),
      )

      if (!this.desired || generation !== this.generation) return
      this.state = 'live'
      this.startedAt = Date.now()
      this.lastError = undefined
      this.failureStreak = 0
      console.log(
        `[stream] live auf Twitch (${this.width}x${this.height}@${this.fps}, ${this.bitrate}) – Seite ${this.pageUrl}`,
      )
      this.emit()
    } catch (error) {
      if (generation !== this.generation || !this.desired) return
      const message = error instanceof Error ? error.message : String(error)
      this.lastError = this.redact(message)
      console.error(`[stream] Start fehlgeschlagen: ${this.lastError}`)
      this.generation += 1
      this.killCurrentChildren()
      this.scheduleRestart()
    }
  }

  private attachStderr(child: ChildProcess, label: string, logLines: boolean) {
    let buffer = ''
    child.stderr?.on('data', (chunk) => {
      buffer += String(chunk)
      const lines = buffer.split(/\r?\n/)
      buffer = lines.pop() ?? ''
      for (const raw of lines) {
        const line = this.redact(raw.trim())
        if (!line) continue
        if (logLines) console.warn(`[stream/${label}] ${line.slice(0, 300)}`)
      }
      if (buffer.length > 4000) buffer = buffer.slice(-2000)
    })
  }

  private handlePipelineEnd(generation: number, reason: string) {
    if (generation !== this.generation || !this.desired) return
    this.lastError = this.redact(reason)
    console.warn(`[stream] Pipeline beendet: ${this.lastError}`)
    this.generation += 1
    this.killCurrentChildren()
    this.state = 'reconnecting'
    this.emit()
    this.scheduleRestart()
  }

  private killCurrentChildren() {
    const children = [this.ffmpeg, this.chromium, this.xvfb].filter(
      (child): child is ChildProcess => Boolean(child),
    )
    this.ffmpeg = null
    this.chromium = null
    this.xvfb = null
    for (const child of children) {
      try {
        if (child.exitCode === null) child.kill('SIGTERM')
      } catch {
        // ignore
      }
    }
    const force = setTimeout(() => {
      for (const child of children) {
        try {
          if (child.exitCode === null) child.kill('SIGKILL')
        } catch {
          // ignore
        }
      }
    }, 1500)
    force.unref?.()
    this.cleanupProfile()
  }

  private scheduleRestart() {
    if (!this.desired || this.restarting) return
    this.restarting = true
    this.restarts += 1
    const delay = Math.min(15000, 1500 * 2 ** Math.min(4, this.failureStreak))
    this.failureStreak += 1
    console.warn(`[stream] Neustart in ${delay} ms (Versuch ${this.restarts})`)
    this.restartTimer = setTimeout(() => {
      this.restartTimer = null
      this.restarting = false
      if (this.desired) void this.launchPipeline()
    }, delay)
    this.restartTimer.unref?.()
  }

  private clearRestart() {
    if (this.restartTimer) {
      clearTimeout(this.restartTimer)
      this.restartTimer = null
    }
    this.restarting = false
  }

  private cleanupProfile() {
    if (!this.profileDir) return
    try {
      rmSync(this.profileDir, { recursive: true, force: true })
    } catch {
      // best effort
    }
    this.profileDir = undefined
  }

  private redact(text: string) {
    if (!this.streamKey) return text
    return text.split(this.streamKey).join('***')
  }

  private emit() {
    try {
      this.onStatusChange?.(this.getStatus())
    } catch {
      // listener errors must never break the stream supervisor
    }
  }
}
