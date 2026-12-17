import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { PointerEvent as ReactPointerEvent, KeyboardEvent as ReactKeyboardEvent } from 'react'
import {
  Camera,
  ChevronDown,
  ChevronUp,
  CloudDownload,
  CloudUpload,
  Copy,
  Eye,
  EyeOff,
  Lock,
  Mic,
  MonitorUp,
  Plus,
  Radio,
  Redo2,
  RefreshCw,
  Trash2,
  Undo2,
  Unlock,
} from 'lucide-react'
import type { StudioApi } from '../hooks/useStudio'
import { API_BASE, api, errorMessage } from '../lib/api'
import type {
  AudioStatus,
  Scene,
  SceneElement,
  SceneElementType,
  SceneSettings,
  StreamStatus,
  TwitchStatus,
} from '../types'
import { MusicQueue } from '../components/MusicQueue'
import { Visualizer } from '../components/Visualizer'

const STAGE_W = 1280
const STAGE_H = 720
const STORAGE_KEY = 'twitch-studio-scenes-v3'

const SOURCE_TYPES: SceneElementType[] = [
  'camera',
  'microphone',
  'screen',
  'chat',
  'timer',
  'music',
  'label',
  'video',
  'image',
  'browser',
]

const SOURCE_LABELS: Record<SceneElementType, string> = {
  camera: 'Kamera',
  microphone: 'Mikrofon',
  screen: 'Bildschirm',
  chat: 'Chat',
  timer: 'Timer',
  music: 'Visualizer',
  label: 'Text',
  video: 'Video',
  image: 'Bild',
  browser: 'Browser',
}

const SOURCE_DEFAULTS: Record<
  SceneElementType,
  { w: number; h: number; settings: SceneSettings }
> = {
  camera: { w: 480, h: 270, settings: {} },
  microphone: { w: 320, h: 120, settings: {} },
  screen: { w: 640, h: 360, settings: {} },
  chat: { w: 320, h: 360, settings: {} },
  timer: { w: 260, h: 100, settings: { seconds: 300 } },
  music: { w: 380, h: 240, settings: { preset: 'bars' } },
  label: { w: 460, h: 96, settings: { text: 'Neuer Text', color: '#ffffff', fontSize: 48 } },
  video: { w: 480, h: 270, settings: { url: '' } },
  image: { w: 360, h: 240, settings: { src: '' } },
  browser: { w: 640, h: 360, settings: { url: '/live' } },
}

function createId(prefix = 'id'): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `${prefix}-${crypto.randomUUID()}`
  }
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2)}`
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value))
}

function createElement(
  type: SceneElementType,
  zIndex: number,
  offset = 0,
): SceneElement {
  const defaults = SOURCE_DEFAULTS[type]
  const offsetAmount = (offset % 6) * 24
  return {
    id: createId('el'),
    type,
    x: clamp(Math.round((STAGE_W - defaults.w) / 2) + offsetAmount - 60, 0, STAGE_W - defaults.w),
    y: clamp(Math.round((STAGE_H - defaults.h) / 2) + offsetAmount - 60, 0, STAGE_H - defaults.h),
    w: defaults.w,
    h: defaults.h,
    rotation: 0,
    opacity: 1,
    zIndex,
    locked: false,
    visible: true,
    settings: { ...defaults.settings },
  }
}

function createDefaultScenes(): Scene[] {
  return [
    {
      id: 'scene-live-arena',
      name: 'Live Arena (OBS)',
      order_index: 0,
      elements: [
        {
          id: 'el-live-browser',
          type: 'browser',
          x: 0,
          y: 0,
          w: STAGE_W,
          h: STAGE_H,
          rotation: 0,
          opacity: 1,
          zIndex: 1,
          locked: false,
          visible: true,
          settings: { url: '/live' },
        },
      ],
    },
    {
      id: 'scene-arena',
      name: 'Arena',
      order_index: 1,
      elements: [
        {
          id: createId('el'),
          type: 'label',
          x: 120,
          y: 60,
          w: 760,
          h: 100,
          rotation: 0,
          opacity: 1,
          zIndex: 3,
          locked: false,
          visible: true,
          settings: { text: 'ARENA LOBBY', color: '#ffffff', fontSize: 64 },
        },
        {
          id: createId('el'),
          type: 'camera',
          x: 80,
          y: 210,
          w: 480,
          h: 270,
          rotation: 0,
          opacity: 1,
          zIndex: 1,
          locked: false,
          visible: true,
          settings: {},
        },
        {
          id: createId('el'),
          type: 'chat',
          x: 600,
          y: 210,
          w: 300,
          h: 360,
          rotation: 0,
          opacity: 1,
          zIndex: 2,
          locked: false,
          visible: true,
          settings: {},
        },
        {
          id: createId('el'),
          type: 'music',
          x: 930,
          y: 210,
          w: 300,
          h: 230,
          rotation: 0,
          opacity: 1,
          zIndex: 1,
          locked: false,
          visible: true,
          settings: { preset: 'bars' },
        },
        {
          id: createId('el'),
          type: 'timer',
          x: 920,
          y: 60,
          w: 300,
          h: 100,
          rotation: 0,
          opacity: 1,
          zIndex: 2,
          locked: false,
          visible: true,
          settings: { seconds: 600 },
        },
      ],
    },
    {
      id: 'scene-lobby',
      name: 'Lobby',
      order_index: 2,
      elements: [
        {
          id: createId('el'),
          type: 'label',
          x: 100,
          y: 70,
          w: 700,
          h: 90,
          rotation: 0,
          opacity: 1,
          zIndex: 2,
          locked: false,
          visible: true,
          settings: { text: 'OFFENE LOBBY', color: '#c4a3ff', fontSize: 56 },
        },
        {
          id: createId('el'),
          type: 'browser',
          x: 100,
          y: 200,
          w: 720,
          h: 400,
          rotation: 0,
          opacity: 1,
          zIndex: 1,
          locked: false,
          visible: true,
          settings: { url: 'https://www.twitch.tv' },
        },
        {
          id: createId('el'),
          type: 'music',
          x: 880,
          y: 200,
          w: 320,
          h: 260,
          rotation: 0,
          opacity: 1,
          zIndex: 1,
          locked: false,
          visible: true,
          settings: { preset: 'circle' },
        },
        {
          id: createId('el'),
          type: 'chat',
          x: 880,
          y: 480,
          w: 320,
          h: 160,
          rotation: 0,
          opacity: 1,
          zIndex: 2,
          locked: false,
          visible: true,
          settings: {},
        },
      ],
    },
    {
      id: 'scene-music',
      name: 'Musik & Visualizer',
      order_index: 3,
      elements: [
        {
          id: createId('el'),
          type: 'label',
          x: 160,
          y: 30,
          w: 760,
          h: 64,
          rotation: 0,
          opacity: 1,
          zIndex: 2,
          locked: false,
          visible: true,
          settings: { text: 'MUSIKWÜNSCHE', color: '#ffffff', fontSize: 42 },
        },
        {
          id: createId('el'),
          type: 'music',
          x: 180,
          y: 140,
          w: 920,
          h: 500,
          rotation: 0,
          opacity: 1,
          zIndex: 1,
          locked: false,
          visible: true,
          settings: { preset: 'wave' },
        },
      ],
    },
  ]
}

function loadLocalScenes(): Scene[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    if (!raw) return createDefaultScenes()
    const parsed = JSON.parse(raw) as unknown
    if (!Array.isArray(parsed) || parsed.length === 0) return createDefaultScenes()
    return (parsed as Scene[]).map((scene, index) => ({
      ...scene,
      order_index: index,
      elements: Array.isArray(scene.elements) ? scene.elements : [],
    }))
  } catch {
    return createDefaultScenes()
  }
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

function formatTime(totalSeconds: number): string {
  const safe = Math.max(0, Math.floor(totalSeconds))
  const minutes = Math.floor(safe / 60)
    .toString()
    .padStart(2, '0')
  const seconds = (safe % 60).toString().padStart(2, '0')
  return `${minutes}:${seconds}`
}

function TimerDisplay({ seconds }: { seconds: number }) {
  const [remaining, setRemaining] = useState(seconds)
  useEffect(() => {
    const interval = setInterval(() => {
      setRemaining((value) => (value > 0 ? value - 1 : seconds))
    }, 1000)
    return () => clearInterval(interval)
  }, [seconds])
  return <div className="source-timer">{formatTime(remaining)}</div>
}

function readCrop(settings: SceneSettings) {
  const x = clamp(Number(settings.cropX ?? 0), 0, 99)
  const y = clamp(Number(settings.cropY ?? 0), 0, 99)
  const w = clamp(Number(settings.cropW ?? 100), 1, 100 - x)
  const h = clamp(Number(settings.cropH ?? 100), 1, 100 - y)
  return { x, y, w, h }
}

function isLikelyIpad() {
  if (typeof navigator === 'undefined') return false
  const ua = navigator.userAgent
  return /iPad/i.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)
}

function normalizeRotation(value: unknown): number {
  const number = Number(value)
  if (!Number.isFinite(number)) return 0
  return ((Math.round(number / 90) * 90) % 360 + 360) % 360
}

/**
 * Correction applied to the *incoming* capture before cropping.
 * iPad Safari often delivers the shared screen rotated 90° clockwise, so the
 * automatic default rotates it 90° counter-clockwise (270° clockwise).
 */
function resolveCaptureRotation(settings: SceneSettings, type: SceneElementType): number {
  const explicit = settings.orientationFix
  if (explicit !== undefined && explicit !== null && explicit !== 'auto') {
    return normalizeRotation(explicit)
  }
  return type === 'screen' && isLikelyIpad() ? 270 : 0
}

function drawCapturedFrame(
  target: CanvasRenderingContext2D,
  video: HTMLVideoElement,
  settings: SceneSettings,
  type: SceneElementType,
  outWidth: number,
  outHeight: number,
  scratch: HTMLCanvasElement,
) {
  const sourceWidth = video.videoWidth
  const sourceHeight = video.videoHeight
  if (sourceWidth <= 0 || sourceHeight <= 0) return false

  const rotation = resolveCaptureRotation(settings, type)
  let source: CanvasImageSource = video
  let usableWidth = sourceWidth
  let usableHeight = sourceHeight

  if (rotation !== 0) {
    const quarterTurn = rotation === 90 || rotation === 270
    const rotatedWidth = quarterTurn ? sourceHeight : sourceWidth
    const rotatedHeight = quarterTurn ? sourceWidth : sourceHeight
    if (scratch.width !== rotatedWidth) scratch.width = rotatedWidth
    if (scratch.height !== rotatedHeight) scratch.height = rotatedHeight
    const scratchContext = scratch.getContext('2d')
    if (!scratchContext) return false
    scratchContext.save()
    scratchContext.setTransform(1, 0, 0, 1, 0, 0)
    scratchContext.clearRect(0, 0, rotatedWidth, rotatedHeight)
    if (rotation === 90) {
      scratchContext.translate(rotatedWidth, 0)
      scratchContext.rotate(Math.PI / 2)
    } else if (rotation === 180) {
      scratchContext.translate(rotatedWidth, rotatedHeight)
      scratchContext.rotate(Math.PI)
    } else {
      scratchContext.translate(0, rotatedHeight)
      scratchContext.rotate(-Math.PI / 2)
    }
    scratchContext.drawImage(video, 0, 0)
    scratchContext.restore()
    source = scratch
    usableWidth = rotatedWidth
    usableHeight = rotatedHeight
  }

  const crop = readCrop(settings)
  const sx = (usableWidth * crop.x) / 100
  const sy = (usableHeight * crop.y) / 100
  const sw = Math.max(1, (usableWidth * crop.w) / 100)
  const sh = Math.max(1, (usableHeight * crop.h) / 100)
  target.drawImage(source, sx, sy, sw, sh, 0, 0, outWidth, outHeight)
  return true
}

function CroppedStreamPreview({
  stream,
  settings,
  aspect,
  type,
}: {
  stream: MediaStream
  settings: SceneSettings
  aspect: number
  type: SceneElementType
}) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null)
  const settingsRef = useRef(settings)
  useEffect(() => {
    settingsRef.current = settings
  }, [settings])
  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) return
    const context = canvas.getContext('2d')
    if (!context) return
    const video = document.createElement('video')
    video.srcObject = stream
    video.muted = true
    video.playsInline = true
    void video.play().catch(() => undefined)
    const scratch = document.createElement('canvas')
    const width = 640
    const height = Math.round(clamp(width / Math.max(0.2, aspect), 120, 720))
    canvas.width = width
    canvas.height = height
    let frame = 0
    const draw = () => {
      drawCapturedFrame(context, video, settingsRef.current, type, width, height, scratch)
      frame = requestAnimationFrame(draw)
    }
    frame = requestAnimationFrame(draw)
    return () => {
      cancelAnimationFrame(frame)
      video.pause()
      video.srcObject = null
    }
  }, [stream, aspect, type])
  return <canvas ref={canvasRef} className="source-media source-canvas" />
}

function useStreamFramePublisher(
  stream: MediaStream | null,
  type: 'screen' | 'camera',
  scene: Scene | undefined,
  sendFrame: (elementId: string, dataUrl: string) => void,
) {
  const sceneRef = useRef<Scene | undefined>(scene)
  useEffect(() => {
    sceneRef.current = scene
  }, [scene])
  const sceneId = scene?.id
  useEffect(() => {
    if (!stream || !sceneId) return
    const video = document.createElement('video')
    video.srcObject = stream
    video.muted = true
    video.playsInline = true
    void video.play().catch(() => undefined)
    const canvas = document.createElement('canvas')
    const scratch = document.createElement('canvas')
    const send = () => {
      if (video.videoWidth <= 0 || video.videoHeight <= 0) return
      const current = sceneRef.current
      if (!current) return
      const elements = current.elements.filter(
        (element) => element.visible && element.type === type,
      )
      for (const element of elements) {
        const outWidth = Math.min(960, Math.max(320, Math.round(element.w)))
        const outHeight = Math.max(120, Math.round(outWidth / Math.max(0.15, element.w / element.h)))
        if (canvas.width !== outWidth || canvas.height !== outHeight) {
          canvas.width = outWidth
          canvas.height = outHeight
        }
        const context = canvas.getContext('2d')
        if (!context) continue
        drawCapturedFrame(
          context,
          video,
          element.settings,
          element.type,
          outWidth,
          outHeight,
          scratch,
        )
        try {
          sendFrame(element.id, canvas.toDataURL('image/jpeg', 0.72))
        } catch {
          // ignore capture frame errors
        }
      }
    }
    const timer = window.setInterval(send, 180)
    return () => {
      window.clearInterval(timer)
      video.pause()
      video.srcObject = null
    }
  }, [stream, type, sceneId, sendFrame])
}

interface SourceContentProps {
  element: SceneElement
  cameraStream: MediaStream | null
  screenStream: MediaStream | null
  micActive: boolean
  micLevel: number
}

function SourceContent({
  element,
  cameraStream,
  screenStream,
  micActive,
  micLevel,
}: SourceContentProps) {
  const settings = element.settings
  if (element.type === 'microphone') {
    return (
      <div className="source-mic">
        <div className="source-mic-head">
          <Mic size={20} />
          <span>{micActive ? 'Mikrofon aktiv' : 'Mikrofon inaktiv'}</span>
        </div>
        <div className="source-mic-meter">
          <div className="source-mic-fill" style={{ width: `${Math.round(micLevel * 100)}%` }} />
        </div>
      </div>
    )
  }
  if (element.type === 'camera') {
    return cameraStream ? (
      <CroppedStreamPreview
        stream={cameraStream}
        settings={settings}
        aspect={element.w / element.h}
        type={element.type}
      />
    ) : (
      <div className="source-placeholder">
        <Camera size={26} />
        <span>Kamera-Vorschau (Mixer starten)</span>
      </div>
    )
  }
  if (element.type === 'screen') {
    return screenStream ? (
      <CroppedStreamPreview
        stream={screenStream}
        settings={settings}
        aspect={element.w / element.h}
        type={element.type}
      />
    ) : (
      <div className="source-placeholder">
        <MonitorUp size={26} />
        <span>Bildschirmfreigabe (Mixer starten)</span>
      </div>
    )
  }
  if (element.type === 'label') {
    return (
      <div
        className="source-label"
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
    return <TimerDisplay key={settings.seconds ?? 300} seconds={settings.seconds ?? 300} />
  }
  if (element.type === 'chat') {
    return (
      <div className="source-chat">
        <strong>Chat-Overlay</strong>
        <span>Socket.IO Chat verbunden</span>
        <span className="source-chat-line">@player: GG!</span>
        <span className="source-chat-line">@gast: Let's go</span>
      </div>
    )
  }
  if (element.type === 'music') {
    return (
      <div className="source-music source-music-live">
        <Visualizer
          preset={settings.preset ?? 'bars'}
          height={Math.max(80, element.h)}
          className="source-music-canvas"
        />
        <span className="source-music-label">Visualizer · {settings.preset ?? 'bars'}</span>
      </div>
    )
  }
  if (element.type === 'image') {
    return settings.src ? (
      <img src={settings.src} alt={settings.text ?? 'Bildquelle'} className="source-media" draggable={false} />
    ) : (
      <div className="source-placeholder">
        <span>Bild-URL in den Eigenschaften setzen</span>
      </div>
    )
  }
  if (element.type === 'video') {
    const url = settings.url ?? ''
    if (!url) {
      return (
        <div className="source-placeholder">
          <span>Video-URL in den Eigenschaften setzen</span>
        </div>
      )
    }
    const embed = toEmbedUrl(url)
    if (embed) {
      return (
        <iframe
          className="source-media"
          src={embed}
          title="Videoquelle"
          allow="autoplay; encrypted-media; picture-in-picture"
          allowFullScreen
        />
      )
    }
    return <video className="source-media" src={url} controls muted playsInline />
  }
  if (element.type === 'browser') {
    const url = settings.url ?? ''
    return url ? (
      <iframe
        className="source-media"
        src={url}
        title="Browserquelle"
        sandbox="allow-scripts allow-same-origin allow-forms"
      />
    ) : (
      <div className="source-placeholder">
        <span>Browser-URL in den Eigenschaften setzen</span>
      </div>
    )
  }
  return null
}

interface NumberInputProps {
  label: string
  value: number
  onChange: (value: number) => void
  min?: number
  max?: number
  step?: number
}

function NumberInput({ label, value, onChange, min, max, step = 1 }: NumberInputProps) {
  return (
    <label className="field">
      <span>{label}</span>
      <input
        type="number"
        value={Number.isFinite(value) ? Math.round(value * 100) / 100 : 0}
        min={min}
        max={max}
        step={step}
        onChange={(event) => {
          const next = Number(event.target.value)
          if (Number.isFinite(next)) onChange(next)
        }}
      />
    </label>
  )
}

const STREAM_STATE_LABELS: Record<StreamStatus['state'], string> = {
  not_configured: 'Nicht konfiguriert',
  unavailable: 'Werkzeuge fehlen',
  stopped: 'Gestoppt',
  starting: 'Startet…',
  live: 'LIVE auf Twitch',
  reconnecting: 'Verbindet neu…',
}

export function StudioPage({ studio }: { studio: StudioApi }) {
  const [scenes, setScenesState] = useState<Scene[]>(loadLocalScenes)
  const scenesRef = useRef<Scene[]>(scenes)
  const [activeSceneId, setActiveSceneId] = useState<string>(() => scenes[0]?.id ?? '')
  const [selectedElementId, setSelectedElementId] = useState<string>('')
  const [history, setHistory] = useState<{ past: Scene[][]; future: Scene[][] }>({
    past: [],
    future: [],
  })
  const historyRef = useRef(history)
  const commitScenes = useCallback((updater: Scene[] | ((prev: Scene[]) => Scene[])) => {
    const previous = scenesRef.current
    const next = typeof updater === 'function' ? updater(previous) : updater
    if (next === previous || JSON.stringify(next) === JSON.stringify(previous)) return
    const nextHistory = {
      past: [...historyRef.current.past.slice(-49), previous],
      future: [],
    }
    historyRef.current = nextHistory
    setHistory(nextHistory)
    scenesRef.current = next
    setScenesState(next)
  }, [])
  const mutateScenesTransient = useCallback((updater: (prev: Scene[]) => Scene[]) => {
    const previous = scenesRef.current
    const next = updater(previous)
    if (next === previous) return
    scenesRef.current = next
    setScenesState(next)
  }, [])
  const commitHistorySnapshot = useCallback((snapshot: Scene[]) => {
    if (JSON.stringify(snapshot) === JSON.stringify(scenesRef.current)) return
    const nextHistory = {
      past: [...historyRef.current.past.slice(-49), snapshot],
      future: [],
    }
    historyRef.current = nextHistory
    setHistory(nextHistory)
  }, [])
  const undo = useCallback(() => {
    const { past, future } = historyRef.current
    if (past.length === 0) return
    const previous = past[past.length - 1]
    const nextHistory = {
      past: past.slice(0, -1),
      future: [scenesRef.current, ...future].slice(0, 50),
    }
    historyRef.current = nextHistory
    setHistory(nextHistory)
    scenesRef.current = previous
    setScenesState(previous)
    setActiveSceneId((current) =>
      previous.some((scene) => scene.id === current) ? current : previous[0]?.id ?? '',
    )
    setSelectedElementId('')
  }, [])
  const redo = useCallback(() => {
    const { past, future } = historyRef.current
    if (future.length === 0) return
    const next = future[0]
    const nextHistory = {
      past: [...past.slice(-49), scenesRef.current],
      future: future.slice(1),
    }
    historyRef.current = nextHistory
    setHistory(nextHistory)
    scenesRef.current = next
    setScenesState(next)
    setActiveSceneId((current) =>
      next.some((scene) => scene.id === current) ? current : next[0]?.id ?? '',
    )
    setSelectedElementId('')
  }, [])
  const [newSourceType, setNewSourceType] = useState<SceneElementType>('camera')
  const [scale, setScale] = useState(1)
  const [cloudMessage, setCloudMessage] = useState('')
  const [cloudBusy, setCloudBusy] = useState(false)

  const viewportRef = useRef<HTMLDivElement | null>(null)

  const [cameraStream, setCameraStream] = useState<MediaStream | null>(null)
  const [screenStream, setScreenStream] = useState<MediaStream | null>(null)
  const [micActive, setMicActive] = useState(false)
  const [micLevel, setMicLevel] = useState(0)
  const [mediaError, setMediaError] = useState('')
  const [videoDevices, setVideoDevices] = useState<MediaDeviceInfo[]>([])
  const [audioDevices, setAudioDevices] = useState<MediaDeviceInfo[]>([])
  const [selectedCameraId, setSelectedCameraId] = useState('')
  const [selectedMicId, setSelectedMicId] = useState('')

  const cameraStreamRef = useRef<MediaStream | null>(null)
  const screenStreamRef = useRef<MediaStream | null>(null)
  const micStreamRef = useRef<MediaStream | null>(null)
  const audioContextRef = useRef<AudioContext | null>(null)
  const meterFrameRef = useRef<number>(0)

  const [twitchStatus, setTwitchStatus] = useState<TwitchStatus | null>(null)
  const [streamStatus, setStreamStatus] = useState<StreamStatus | null>(null)
  const [streamBusy, setStreamBusy] = useState(false)
  const [streamError, setStreamError] = useState('')
  const [audioStatus, setAudioStatus] = useState<AudioStatus | null>(null)
  const [audioTestBusy, setAudioTestBusy] = useState(false)
  const [audioMessage, setAudioMessage] = useState('')
  const [liveBusy, setLiveBusy] = useState(false)

  const activeScene = useMemo(
    () => scenes.find((scene) => scene.id === activeSceneId) ?? scenes[0],
    [scenes, activeSceneId],
  )
  const selectedElement = useMemo(
    () => activeScene?.elements.find((element) => element.id === selectedElementId) ?? null,
    [activeScene, selectedElementId],
  )

  useStreamFramePublisher(
    screenStream,
    'screen',
    studio.liveScene ?? undefined,
    studio.sendScreenFrame,
  )
  useStreamFramePublisher(
    cameraStream,
    'camera',
    studio.liveScene ?? undefined,
    studio.sendScreenFrame,
  )

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null
      if (
        target &&
        (['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName) || target.isContentEditable)
      ) {
        return
      }
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'z') {
        event.preventDefault()
        if (event.shiftKey) redo()
        else undo()
      } else if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'y') {
        event.preventDefault()
        redo()
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [redo, undo])

  useEffect(() => {
    if (!activeScene || studio.liveScene?.id !== activeScene.id) return
    const timer = window.setTimeout(() => {
      void api.setLiveScene(activeScene).catch(() => undefined)
    }, 280)
    return () => window.clearTimeout(timer)
  }, [activeScene, studio.liveScene?.id])

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(scenes))
    } catch {
      // Storage can be unavailable in private mode; in-memory editing still works.
    }
  }, [scenes])

  useEffect(() => {
    const viewport = viewportRef.current
    if (!viewport) return
    const updateScale = () => {
      const width = viewport.clientWidth
      if (width > 0) setScale(width / STAGE_W)
    }
    updateScale()
    if (typeof ResizeObserver !== 'undefined') {
      const observer = new ResizeObserver(updateScale)
      observer.observe(viewport)
      return () => observer.disconnect()
    }
    window.addEventListener('resize', updateScale)
    return () => window.removeEventListener('resize', updateScale)
  }, [])

  useEffect(() => {
    let cancelled = false
    const loadStatus = () => {
      api
        .twitchStatus()
        .then((status) => {
          if (!cancelled) {
            setTwitchStatus(status)
            if (status.stream) setStreamStatus(status.stream)
          }
        })
        .catch(() => undefined)
      api
        .streamStatus()
        .then((status) => {
          if (!cancelled) setStreamStatus(status)
        })
        .catch(() => undefined)
      api
        .audioStatus()
        .then((status) => {
          if (!cancelled) setAudioStatus(status)
        })
        .catch(() => undefined)
    }
    loadStatus()
    const timer = window.setInterval(loadStatus, 5000)
    return () => {
      cancelled = true
      window.clearInterval(timer)
    }
  }, [])

  const handleStreamAction = async (action: 'start' | 'stop', tokenOverride?: string) => {
    setStreamBusy(true)
    setStreamError('')
    try {
      const stored =
        tokenOverride ?? window.localStorage.getItem('twitch-studio-admin-token') ?? undefined
      const status =
        action === 'start' ? await api.streamStart(stored) : await api.streamStop(stored)
      setStreamStatus(status)
    } catch (error) {
      const message = errorMessage(error)
      if (action === 'start' || action === 'stop') {
        if (/Admin-Token|forbidden/i.test(message) && !tokenOverride) {
          const token = window.prompt('Admin-Token für Stream-Steuerung eingeben:')
          if (token?.trim()) {
            window.localStorage.setItem('twitch-studio-admin-token', token.trim())
            setStreamBusy(false)
            return await handleStreamAction(action, token.trim())
          }
        }
      }
      setStreamError(message)
    } finally {
      setStreamBusy(false)
    }
  }

  const handleAudioTest = async () => {
    setAudioTestBusy(true)
    setAudioMessage('')
    try {
      const result = await api.audioTest()
      setAudioMessage(result.message)
      setAudioStatus(await api.audioStatus())
    } catch (error) {
      setAudioMessage(errorMessage(error))
    } finally {
      setAudioTestBusy(false)
    }
  }

  useEffect(() => {
    return () => {
      cancelAnimationFrame(meterFrameRef.current)
      audioContextRef.current?.close().catch(() => undefined)
      cameraStreamRef.current?.getTracks().forEach((track) => track.stop())
      screenStreamRef.current?.getTracks().forEach((track) => track.stop())
      micStreamRef.current?.getTracks().forEach((track) => track.stop())
    }
  }, [])

  const updateScene = useCallback((sceneId: string, updater: (scene: Scene) => Scene) => {
    commitScenes((prev) => prev.map((scene) => (scene.id === sceneId ? updater(scene) : scene)))
  }, [commitScenes])

  const patchElement = useCallback(
    (sceneId: string, elementId: string, patch: Partial<SceneElement>) => {
      updateScene(sceneId, (scene) => ({
        ...scene,
        elements: scene.elements.map((element) =>
          element.id === elementId ? { ...element, ...patch } : element,
        ),
      }))
    },
    [updateScene],
  )

  const patchSettings = useCallback(
    (element: SceneElement, patch: Partial<SceneSettings>) => {
      if (!activeScene) return
      patchElement(activeScene.id, element.id, {
        settings: { ...element.settings, ...patch },
      })
    },
    [activeScene, patchElement],
  )

  const addScene = () => {
    const scene: Scene = {
      id: createId('scene'),
      name: `Szene ${scenes.length + 1}`,
      elements: [],
      order_index: scenes.length,
    }
    commitScenes((prev) => [...prev, scene])
    setActiveSceneId(scene.id)
    setSelectedElementId('')
  }

  const duplicateScene = (sceneId: string) => {
    const source = scenes.find((scene) => scene.id === sceneId)
    if (!source) return
    const copy: Scene = {
      ...source,
      id: createId('scene'),
      name: `${source.name} Kopie`,
      elements: source.elements.map((element) => ({
        ...element,
        id: createId('el'),
        settings: { ...element.settings },
      })),
    }
    commitScenes((prev) => {
      const index = prev.findIndex((scene) => scene.id === sceneId)
      const next = [...prev]
      next.splice(index + 1, 0, copy)
      return next.map((scene, order) => ({ ...scene, order_index: order }))
    })
    setActiveSceneId(copy.id)
    setSelectedElementId('')
  }

  const deleteScene = (sceneId: string) => {
    const currentScenes = scenesRef.current
    const remaining = currentScenes.filter((scene) => scene.id !== sceneId)
    setSelectedElementId('')
    if (remaining.length === 0) {
      const fresh: Scene = { id: createId('scene'), name: 'Szene 1', elements: [] }
      commitScenes([fresh])
      setActiveSceneId(fresh.id)
    } else {
      const next = remaining.map((scene, order) => ({ ...scene, order_index: order }))
      commitScenes(next)
      if (activeSceneId === sceneId) {
        const index = currentScenes.findIndex((scene) => scene.id === sceneId)
        const fallback = next[Math.min(Math.max(index, 0), next.length - 1)]
        setActiveSceneId(fallback.id)
      }
    }
    if (studio.liveScene?.id === sceneId) {
      void api.setLiveScene(null).catch((error) => setCloudMessage(errorMessage(error)))
    }
    void api.deleteScene(sceneId).catch((error) => {
      if (error instanceof Error && error.message.includes('404')) return
      setCloudMessage(errorMessage(error))
    })
  }

  const goLive = async (scene: Scene) => {
    setLiveBusy(true)
    setCloudMessage('')
    try {
      await api.saveScene({
        ...scene,
        order_index: scenes.findIndex((entry) => entry.id === scene.id),
      })
      await api.setLiveScene(scene)
      setCloudMessage(`Szene „${scene.name}“ ist jetzt live im Stream.`)
    } catch (error) {
      setCloudMessage(errorMessage(error))
    } finally {
      setLiveBusy(false)
    }
  }

  const goArena = async () => {
    setLiveBusy(true)
    setCloudMessage('')
    try {
      await api.setLiveScene(null)
      setCloudMessage('Arena-Show ist wieder live im Stream.')
    } catch (error) {
      setCloudMessage(errorMessage(error))
    } finally {
      setLiveBusy(false)
    }
  }

  const moveScene = (sceneId: string, direction: -1 | 1) => {
    commitScenes((prev) => {
      const index = prev.findIndex((scene) => scene.id === sceneId)
      const target = index + direction
      if (index < 0 || target < 0 || target >= prev.length) return prev
      const next = [...prev]
      const [moved] = next.splice(index, 1)
      next.splice(target, 0, moved)
      return next.map((scene, order) => ({ ...scene, order_index: order }))
    })
  }

  const addElement = () => {
    if (!activeScene) return
    const maxZ = activeScene.elements.reduce((max, element) => Math.max(max, element.zIndex), -1)
    const element = createElement(newSourceType, maxZ + 1, activeScene.elements.length)
    updateScene(activeScene.id, (scene) => ({
      ...scene,
      elements: [...scene.elements, element],
    }))
    setSelectedElementId(element.id)
  }

  const duplicateElement = (element: SceneElement) => {
    if (!activeScene) return
    const maxZ = activeScene.elements.reduce((max, item) => Math.max(max, item.zIndex), -1)
    const copy: SceneElement = {
      ...element,
      id: createId('el'),
      x: clamp(element.x + 24, 0, STAGE_W - element.w),
      y: clamp(element.y + 24, 0, STAGE_H - element.h),
      zIndex: maxZ + 1,
      settings: { ...element.settings },
    }
    updateScene(activeScene.id, (scene) => ({
      ...scene,
      elements: [...scene.elements, copy],
    }))
    setSelectedElementId(copy.id)
  }

  const removeElement = (elementId: string) => {
    if (!activeScene) return
    updateScene(activeScene.id, (scene) => ({
      ...scene,
      elements: scene.elements.filter((element) => element.id !== elementId),
    }))
    if (selectedElementId === elementId) setSelectedElementId('')
  }

  const changeLayer = (element: SceneElement, mode: 'front' | 'back') => {
    if (!activeScene) return
    const zValues = activeScene.elements.map((item) => item.zIndex)
    const nextZ = mode === 'front' ? Math.max(...zValues, 0) + 1 : Math.min(...zValues, 0) - 1
    patchElement(activeScene.id, element.id, { zIndex: nextZ })
  }

  const startInteraction = (
    event: ReactPointerEvent,
    element: SceneElement,
    mode: 'move' | 'resize' | 'rotate',
  ) => {
    if (!activeScene || !viewportRef.current) return
    event.stopPropagation()
    event.preventDefault()
    setSelectedElementId(element.id)
    if (element.locked) return

    const rect = viewportRef.current.getBoundingClientRect()
    if (rect.width === 0 || rect.height === 0) return
    const scaleX = STAGE_W / rect.width
    const scaleY = STAGE_H / rect.height
    const startX = event.clientX
    const startY = event.clientY
    const start = {
      x: element.x,
      y: element.y,
      w: element.w,
      h: element.h,
      rotation: element.rotation,
    }
    const sceneId = activeScene.id
    const elementId = element.id
    const startingScenes = scenesRef.current
    const centerX = rect.left + (element.x + element.w / 2) / scaleX
    const centerY = rect.top + (element.y + element.h / 2) / scaleY
    const patchTransient = (patch: Partial<SceneElement>) => {
      mutateScenesTransient((prev) =>
        prev.map((scene) =>
          scene.id === sceneId
            ? {
                ...scene,
                elements: scene.elements.map((item) =>
                  item.id === elementId ? { ...item, ...patch } : item,
                ),
              }
            : scene,
        ),
      )
    }

    const handleMove = (moveEvent: PointerEvent) => {
      const dx = (moveEvent.clientX - startX) * scaleX
      const dy = (moveEvent.clientY - startY) * scaleY
      if (mode === 'move') {
        patchTransient({
          x: Math.round(clamp(start.x + dx, 0, Math.max(0, STAGE_W - start.w))),
          y: Math.round(clamp(start.y + dy, 0, Math.max(0, STAGE_H - start.h))),
        })
      } else if (mode === 'resize') {
        patchTransient({
          w: Math.round(clamp(start.w + dx, 40, STAGE_W - start.x)),
          h: Math.round(clamp(start.h + dy, 40, STAGE_H - start.y)),
        })
      } else {
        const angle =
          (Math.atan2(moveEvent.clientY - centerY, moveEvent.clientX - centerX) * 180) /
          Math.PI
        patchTransient({
          rotation: Math.round(((angle + 90 + 180) % 360) - 180),
        })
      }
    }
    const handleUp = () => {
      window.removeEventListener('pointermove', handleMove)
      window.removeEventListener('pointerup', handleUp)
      window.removeEventListener('pointercancel', handleUp)
      commitHistorySnapshot(startingScenes)
    }
    window.addEventListener('pointermove', handleMove)
    window.addEventListener('pointerup', handleUp)
    window.addEventListener('pointercancel', handleUp)
  }

  const handleCanvasKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    if (!activeScene || !selectedElement) return
    if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(event.key)) {
      if (selectedElement.locked) return
      event.preventDefault()
      const step = event.shiftKey ? 10 : 1
      let dx = 0
      let dy = 0
      if (event.key === 'ArrowLeft') dx = -step
      if (event.key === 'ArrowRight') dx = step
      if (event.key === 'ArrowUp') dy = -step
      if (event.key === 'ArrowDown') dy = step
      patchElement(activeScene.id, selectedElement.id, {
        x: clamp(selectedElement.x + dx, 0, STAGE_W - selectedElement.w),
        y: clamp(selectedElement.y + dy, 0, STAGE_H - selectedElement.h),
      })
    } else if (event.key === 'Delete' || event.key === 'Backspace') {
      event.preventDefault()
      removeElement(selectedElement.id)
    }
  }

  const saveToCloud = async () => {
    setCloudBusy(true)
    setCloudMessage('')
    try {
      for (const [index, scene] of scenes.entries()) {
        await api.saveScene({ ...scene, order_index: index })
      }
      setCloudMessage(`${scenes.length} Szene(n) in der Cloud gespeichert.`)
    } catch (error) {
      setCloudMessage(errorMessage(error))
    } finally {
      setCloudBusy(false)
    }
  }

  const loadFromCloud = async () => {
    setCloudBusy(true)
    setCloudMessage('')
    try {
      const remote = await api.getScenes()
      if (remote.length === 0) {
        setCloudMessage('Keine Szenen in der Cloud vorhanden.')
        return
      }
      commitScenes(remote)
      setActiveSceneId(remote[0].id)
      setSelectedElementId('')
      setCloudMessage(`${remote.length} Szene(n) aus der Cloud geladen.`)
    } catch (error) {
      setCloudMessage(errorMessage(error))
    } finally {
      setCloudBusy(false)
    }
  }

  const refreshDevices = async () => {
    if (!navigator.mediaDevices?.enumerateDevices) return
    try {
      const devices = await navigator.mediaDevices.enumerateDevices()
      setVideoDevices(devices.filter((device) => device.kind === 'videoinput'))
      setAudioDevices(devices.filter((device) => device.kind === 'audioinput'))
    } catch {
      // Device listing is best effort.
    }
  }

  const mediaErrorText = (error: unknown): string => {
    if (error instanceof DOMException) {
      if (error.name === 'NotAllowedError' || error.name === 'SecurityError') {
        return 'Berechtigung verweigert. Bitte Gerätezugriff im Browser erlauben.'
      }
      if (error.name === 'NotFoundError') return 'Kein passendes Gerät gefunden.'
      if (error.name === 'NotReadableError') return 'Gerät wird bereits von einer anderen Anwendung verwendet.'
    }
    return errorMessage(error)
  }

  const stopScreen = useCallback(() => {
    screenStreamRef.current?.getTracks().forEach((track) => track.stop())
    screenStreamRef.current = null
    setScreenStream(null)
  }, [])

  const startCamera = async (deviceId?: string) => {
    setMediaError('')
    if (!navigator.mediaDevices?.getUserMedia) {
      setMediaError('Kamera wird in diesem Browser/Kontext nicht unterstützt (HTTPS oder localhost nötig).')
      return
    }
    try {
      cameraStreamRef.current?.getTracks().forEach((track) => track.stop())
      const stream = await navigator.mediaDevices.getUserMedia({
        video: deviceId ? { deviceId: { exact: deviceId } } : true,
        audio: false,
      })
      cameraStreamRef.current = stream
      setCameraStream(stream)
      await refreshDevices()
      const track = stream.getVideoTracks()[0]
      const settings = track?.getSettings()
      if (settings?.deviceId) setSelectedCameraId(settings.deviceId)
    } catch (error) {
      setMediaError(mediaErrorText(error))
    }
  }

  const stopCamera = () => {
    cameraStreamRef.current?.getTracks().forEach((track) => track.stop())
    cameraStreamRef.current = null
    setCameraStream(null)
  }

  const startScreen = async () => {
    setMediaError('')
    if (!navigator.mediaDevices?.getDisplayMedia) {
      setMediaError('Bildschirmfreigabe wird in diesem Browser/Kontext nicht unterstützt.')
      return
    }
    try {
      screenStreamRef.current?.getTracks().forEach((track) => track.stop())
      const stream = await navigator.mediaDevices.getDisplayMedia({ video: true, audio: false })
      screenStreamRef.current = stream
      setScreenStream(stream)
      stream.getVideoTracks()[0]?.addEventListener('ended', stopScreen)
    } catch (error) {
      setMediaError(mediaErrorText(error))
    }
  }

  const stopMic = useCallback(() => {
    cancelAnimationFrame(meterFrameRef.current)
    audioContextRef.current?.close().catch(() => undefined)
    audioContextRef.current = null
    micStreamRef.current?.getTracks().forEach((track) => track.stop())
    micStreamRef.current = null
    setMicActive(false)
    setMicLevel(0)
  }, [])

  const startMic = async (deviceId?: string) => {
    setMediaError('')
    if (!navigator.mediaDevices?.getUserMedia) {
      setMediaError('Mikrofon wird in diesem Browser/Kontext nicht unterstützt.')
      return
    }
    try {
      cancelAnimationFrame(meterFrameRef.current)
      audioContextRef.current?.close().catch(() => undefined)
      micStreamRef.current?.getTracks().forEach((track) => track.stop())
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: deviceId ? { deviceId: { exact: deviceId } } : true,
        video: false,
      })
      micStreamRef.current = stream
      setMicActive(true)
      await refreshDevices()
      const track = stream.getAudioTracks()[0]
      const settings = track?.getSettings()
      if (settings?.deviceId) setSelectedMicId(settings.deviceId)

      const AudioContextClass =
        window.AudioContext ??
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
      if (!AudioContextClass) return
      const audioContext = new AudioContextClass()
      audioContextRef.current = audioContext
      const source = audioContext.createMediaStreamSource(stream)
      const analyser = audioContext.createAnalyser()
      analyser.fftSize = 256
      source.connect(analyser)
      const data = new Uint8Array(analyser.fftSize)
      let lastUpdate = 0

      const updateMeter = (timestamp: number) => {
        analyser.getByteTimeDomainData(data)
        let sum = 0
        for (const sample of data) {
          const normalized = (sample - 128) / 128
          sum += normalized * normalized
        }
        const rms = Math.sqrt(sum / data.length)
        if (timestamp - lastUpdate > 70) {
          lastUpdate = timestamp
          setMicLevel(clamp(rms * 3.2, 0, 1))
        }
        meterFrameRef.current = requestAnimationFrame(updateMeter)
      }
      meterFrameRef.current = requestAnimationFrame(updateMeter)
    } catch (error) {
      setMediaError(mediaErrorText(error))
    }
  }

  const sortedElements = useMemo(
    () =>
      activeScene
        ? [...activeScene.elements].sort((a, b) => a.zIndex - b.zIndex)
        : [],
    [activeScene],
  )
  const sourcesByLayer = useMemo(
    () => (activeScene ? [...activeScene.elements].sort((a, b) => b.zIndex - a.zIndex) : []),
    [activeScene],
  )

  const twitchRedirectUri =
    typeof window !== 'undefined' ? `${window.location.origin}/twitch/callback` : ''
  const twitchLoginUrl = `${API_BASE}/api/twitch/login?redirect_uri=${encodeURIComponent(twitchRedirectUri)}`
  const isActiveSceneLive = Boolean(activeScene && studio.liveScene?.id === activeScene.id)
  const selectedCrop = selectedElement ? readCrop(selectedElement.settings) : null
  const selectedOrientation =
    selectedElement?.settings.orientationFix === undefined ||
    selectedElement.settings.orientationFix === null ||
    selectedElement.settings.orientationFix === 'auto'
      ? 'auto'
      : String(normalizeRotation(selectedElement.settings.orientationFix))
  const automaticOrientation =
    selectedElement?.type === 'screen' && isLikelyIpad() ? 270 : 0

  const updateSelectedCrop = (
    patch: Partial<Pick<SceneSettings, 'cropX' | 'cropY' | 'cropW' | 'cropH'>>,
  ) => {
    if (!selectedElement) return
    const crop = readCrop({ ...selectedElement.settings, ...patch })
    patchSettings(selectedElement, {
      cropX: crop.x,
      cropY: crop.y,
      cropW: crop.w,
      cropH: crop.h,
    })
  }

  return (
    <div className="page studio-page">
      <div className="studio-layout">
        <aside className="panel scenes-panel">
          <div className="panel-header">
            <h2>Szenen</h2>
            <button type="button" className="btn btn-small btn-primary" onClick={addScene}>
              <Plus size={15} /> Neu
            </button>
          </div>
          <ul className="scene-list">
            {scenes.map((scene, index) => (
              <li
                key={scene.id}
                className={`scene-item ${scene.id === activeScene?.id ? 'is-active' : ''}`}
              >
                <button
                  type="button"
                  className="scene-select"
                  onClick={() => {
                    setActiveSceneId(scene.id)
                    setSelectedElementId('')
                  }}
                >
                  <span>{scene.name}</span>
                  {studio.liveScene?.id === scene.id && (
                    <span className="scene-live-badge">LIVE</span>
                  )}
                </button>
                <div className="scene-actions">
                  <button
                    type="button"
                    className="icon-btn"
                    onClick={() => moveScene(scene.id, -1)}
                    disabled={index === 0}
                    aria-label="Szene nach oben"
                    title="Nach oben"
                  >
                    <ChevronUp size={15} />
                  </button>
                  <button
                    type="button"
                    className="icon-btn"
                    onClick={() => moveScene(scene.id, 1)}
                    disabled={index === scenes.length - 1}
                    aria-label="Szene nach unten"
                    title="Nach unten"
                  >
                    <ChevronDown size={15} />
                  </button>
                  <button
                    type="button"
                    className="icon-btn"
                    onClick={() => duplicateScene(scene.id)}
                    aria-label="Szene duplizieren"
                    title="Duplizieren"
                  >
                    <Copy size={15} />
                  </button>
                  <button
                    type="button"
                    className="icon-btn danger"
                    onClick={() => deleteScene(scene.id)}
                    aria-label="Szene löschen"
                    title="Löschen"
                  >
                    <Trash2 size={15} />
                  </button>
                </div>
              </li>
            ))}
          </ul>

          <div className="panel-divider" />

          <div className="panel-header">
            <h2>Quellen</h2>
            <span className="badge">{sourcesByLayer.length}</span>
          </div>
          <div className="source-add-row">
            <label className="sr-only" htmlFor="new-source-type">
              Quellentyp
            </label>
            <select
              id="new-source-type"
              value={newSourceType}
              onChange={(event) => setNewSourceType(event.target.value as SceneElementType)}
            >
              {SOURCE_TYPES.map((type) => (
                <option key={type} value={type}>
                  {SOURCE_LABELS[type]}
                </option>
              ))}
            </select>
            <button type="button" className="btn btn-small btn-primary" onClick={addElement}>
              <Plus size={15} /> Hinzufügen
            </button>
          </div>
          <ul className="source-list">
            {sourcesByLayer.length === 0 && (
              <li className="muted">Noch keine Quellen in dieser Szene.</li>
            )}
            {sourcesByLayer.map((element) => (
              <li
                key={element.id}
                className={`source-item ${element.id === selectedElementId ? 'is-active' : ''}`}
              >
                <button
                  type="button"
                  className="source-select"
                  onClick={() => setSelectedElementId(element.id)}
                >
                  <span className={`source-dot type-${element.type}`} />
                  <span>{SOURCE_LABELS[element.type]}</span>
                </button>
                <div className="source-actions">
                  <button
                    type="button"
                    className="icon-btn"
                    onClick={() =>
                      activeScene &&
                      patchElement(activeScene.id, element.id, { visible: !element.visible })
                    }
                    aria-label={element.visible ? 'Quelle verstecken' : 'Quelle anzeigen'}
                    title={element.visible ? 'Verstecken' : 'Anzeigen'}
                  >
                    {element.visible ? <Eye size={15} /> : <EyeOff size={15} />}
                  </button>
                  <button
                    type="button"
                    className="icon-btn"
                    onClick={() =>
                      activeScene &&
                      patchElement(activeScene.id, element.id, { locked: !element.locked })
                    }
                    aria-label={element.locked ? 'Quelle entsperren' : 'Quelle sperren'}
                    title={element.locked ? 'Entsperren' : 'Sperren'}
                  >
                    {element.locked ? <Lock size={15} /> : <Unlock size={15} />}
                  </button>
                </div>
              </li>
            ))}
          </ul>
        </aside>

        <main className="studio-center">
          <section className="panel canvas-panel">
            <div className="canvas-toolbar">
              <div>
                <h2>{activeScene?.name ?? 'Keine Szene'}</h2>
                <span className="muted small">
                  {STAGE_W}×{STAGE_H} · {activeScene?.elements.length ?? 0} Quellen
                </span>
              </div>
              <div className="toolbar-actions">
                <button
                  type="button"
                  className="icon-btn"
                  onClick={undo}
                  disabled={history.past.length === 0}
                  title="Rückgängig (Strg+Z)"
                  aria-label="Rückgängig"
                >
                  <Undo2 size={16} />
                </button>
                <button
                  type="button"
                  className="icon-btn"
                  onClick={redo}
                  disabled={history.future.length === 0}
                  title="Wiederholen (Strg+Shift+Z)"
                  aria-label="Wiederholen"
                >
                  <Redo2 size={16} />
                </button>
                <button
                  type="button"
                  className={`btn btn-small ${isActiveSceneLive ? 'btn-active' : 'btn-primary'}`}
                  onClick={() => activeScene && void goLive(activeScene)}
                  disabled={!activeScene || liveBusy}
                  title="Aktuelle Szene in den Live-Stream senden"
                >
                  <Radio size={15} /> {isActiveSceneLive ? 'Live aktualisieren' : 'Szene live senden'}
                </button>
                {studio.liveScene && (
                  <button
                    type="button"
                    className="btn btn-small"
                    onClick={() => void goArena()}
                    disabled={liveBusy}
                    title="Zur autonomen Arena-Show zurückwechseln"
                  >
                    Arena-Show
                  </button>
                )}
                <a className="btn btn-small" href="/live" target="_blank" rel="noreferrer">
                  Live-Bühne öffnen ↗
                </a>
                <button
                  type="button"
                  className="btn btn-small"
                  onClick={saveToCloud}
                  disabled={cloudBusy}
                  title="Alle Szenen in Turso/Server speichern"
                >
                  <CloudUpload size={15} /> Cloud speichern
                </button>
                <button
                  type="button"
                  className="btn btn-small"
                  onClick={loadFromCloud}
                  disabled={cloudBusy}
                  title="Szenen vom Server laden"
                >
                  <CloudDownload size={15} /> Cloud laden
                </button>
              </div>
            </div>
            {cloudMessage && <p className="form-info">{cloudMessage}</p>}
            <div
              className="canvas-viewport"
              ref={viewportRef}
              tabIndex={0}
              onKeyDown={handleCanvasKeyDown}
              onPointerDown={() => setSelectedElementId('')}
              aria-label="Szenen-Vorschau. Pfeiltasten verschieben die ausgewählte Quelle."
            >
              <div
                className="canvas-stage"
                style={{ width: STAGE_W, height: STAGE_H, transform: `scale(${scale})` }}
              >
                {sortedElements
                  .filter((element) => element.visible)
                  .map((element) => (
                    <div
                      key={element.id}
                      className={`canvas-element type-${element.type} ${
                        element.id === selectedElementId ? 'is-selected' : ''
                      } ${element.locked ? 'is-locked' : ''}`}
                      style={{
                        left: element.x,
                        top: element.y,
                        width: element.w,
                        height: element.h,
                        transform: `rotate(${element.rotation}deg)`,
                        opacity: element.opacity,
                        zIndex: element.zIndex,
                      }}
                      onPointerDown={(event) => startInteraction(event, element, 'move')}
                    >
                      <SourceContent
                        element={element}
                        cameraStream={cameraStream}
                        screenStream={screenStream}
                        micActive={micActive}
                        micLevel={micLevel}
                      />
                      {element.id === selectedElementId && !element.locked && (
                        <>
                          <div
                            className="handle handle-rotate"
                            data-handle="rotate"
                            title="Drehen"
                            onPointerDown={(event) => startInteraction(event, element, 'rotate')}
                          />
                          <div
                            className="handle handle-resize"
                            data-handle="resize"
                            title="Größe ändern"
                            onPointerDown={(event) => startInteraction(event, element, 'resize')}
                          />
                        </>
                      )}
                      {element.locked && element.id === selectedElementId && (
                        <div className="locked-badge">
                          <Lock size={14} /> gesperrt
                        </div>
                      )}
                    </div>
                  ))}
              </div>
            </div>
            <p className="canvas-hint muted small">
              Ziehen zum Verschieben · Ecken-Handle zum Skalieren · oberer Punkt zum Drehen ·
              Pfeiltasten zum Nudgen · Strg+Z Rückgängig
            </p>
          </section>

          <section className="panel stream-preview-panel">
            <div className="panel-header">
              <h2>Stream-Vorschau</h2>
              <span className={`status-pill ${isActiveSceneLive ? 'status-ok' : ''}`}>
                {studio.liveScene ? `Live: ${studio.liveScene.name}` : 'Live: Arena-Show'}
              </span>
            </div>
            <div className="stream-preview-frame">
              <iframe src="/live?preview=1" title="Stream-Vorschau" />
            </div>
          </section>

          <div className="studio-tools-grid">
            <section className="panel media-panel">
              <div className="panel-header">
                <h2>Kamera, Audio &amp; Bildschirm</h2>
              </div>
              <div className="media-buttons">
                <button
                  type="button"
                  className={`btn ${cameraStream ? 'btn-active' : ''}`}
                  onClick={() => (cameraStream ? stopCamera() : startCamera(selectedCameraId || undefined))}
                >
                  <Camera size={16} /> {cameraStream ? 'Kamera stoppen' : 'Kamera starten'}
                </button>
                <button
                  type="button"
                  className={`btn ${micActive ? 'btn-active' : ''}`}
                  onClick={() => (micActive ? stopMic() : startMic(selectedMicId || undefined))}
                >
                  <Mic size={16} /> {micActive ? 'Mikrofon stoppen' : 'Mikrofon starten'}
                </button>
                <button
                  type="button"
                  className={`btn ${screenStream ? 'btn-active' : ''}`}
                  onClick={() => (screenStream ? stopScreen() : startScreen())}
                >
                  <MonitorUp size={16} /> {screenStream ? 'Freigabe stoppen' : 'Bildschirm teilen'}
                </button>
              </div>
              {mediaError && (
                <p className="form-error" role="alert">
                  {mediaError}
                </p>
              )}
              <div className="media-controls">
                <label className="field">
                  <span>Kamera-Gerät</span>
                  <select
                    value={selectedCameraId}
                    onChange={(event) => {
                      const nextId = event.target.value
                      setSelectedCameraId(nextId)
                      if (cameraStream) void startCamera(nextId)
                    }}
                  >
                    <option value="">Standard</option>
                    {videoDevices.map((device, index) => (
                      <option key={device.deviceId || index} value={device.deviceId}>
                        {device.label || `Kamera ${index + 1}`}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="field">
                  <span>Mikrofon-Gerät</span>
                  <select
                    value={selectedMicId}
                    onChange={(event) => {
                      const nextId = event.target.value
                      setSelectedMicId(nextId)
                      if (micActive) void startMic(nextId)
                    }}
                  >
                    <option value="">Standard</option>
                    {audioDevices.map((device, index) => (
                      <option key={device.deviceId || index} value={device.deviceId}>
                        {device.label || `Mikrofon ${index + 1}`}
                      </option>
                    ))}
                  </select>
                </label>
              </div>
              <div className="meter-row">
                <span className="muted small">Mikrofon-Pegel</span>
                <div className="meter" role="meter" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(micLevel * 100)}>
                  <div className="meter-fill" style={{ width: `${Math.round(micLevel * 100)}%` }} />
                </div>
                <span className="small mono">{Math.round(micLevel * 100)}%</span>
              </div>
              <div className="twitch-box">
                <div className="twitch-status">
                  <strong>Twitch</strong>
                  {twitchStatus?.authenticated ? (
                    <span className="status-pill status-ok">Verbunden</span>
                  ) : twitchStatus?.configured ? (
                    <span className="status-pill">Konfiguriert, nicht angemeldet</span>
                  ) : (
                    <span className="status-pill">Nicht konfiguriert</span>
                  )}
                </div>
                {twitchStatus?.configured ? (
                  <a className="btn btn-small" href={twitchLoginUrl}>
                    Mit Twitch verbinden
                  </a>
                ) : (
                  <p className="muted small">
                    Setze <code>TWITCH_CLIENT_ID</code> und <code>TWITCH_CLIENT_SECRET</code> in
                    der <code>.env</code>, um OAuth zu aktivieren.
                  </p>
                )}
                <div className="stream-control">
                  <div className="twitch-status">
                    <strong>Live-Stream</strong>
                    <span
                      className={`status-pill ${
                        streamStatus?.state === 'live' ? 'status-ok' : ''
                      }`}
                    >
                      {streamStatus ? STREAM_STATE_LABELS[streamStatus.state] : 'Lädt…'}
                    </span>
                  </div>
                  {streamStatus?.lastError && (
                    <p className="form-error small">{streamStatus.lastError}</p>
                  )}
                  {streamStatus && !streamStatus.configured && (
                    <p className="muted small">
                      Setze <code>TWITCH_STREAM_KEY</code> in der <code>.env</code>, damit der
                      Server autonom zu Twitch streamt.
                    </p>
                  )}
                  {streamStatus?.configured && (
                    <div className="button-row">
                      <button
                        type="button"
                        className="btn btn-small btn-primary"
                        disabled={
                          streamBusy ||
                          ['live', 'starting', 'unavailable', 'not_configured'].includes(
                            streamStatus.state,
                          )
                        }
                        onClick={() => void handleStreamAction('start')}
                      >
                        Stream starten
                      </button>
                      <button
                        type="button"
                        className="btn btn-small"
                        disabled={
                          streamBusy ||
                          ['stopped', 'unavailable', 'not_configured'].includes(streamStatus.state)
                        }
                        onClick={() => void handleStreamAction('stop')}
                      >
                        Stream stoppen
                      </button>
                    </div>
                  )}
                  {streamError && <p className="form-error small">{streamError}</p>}
                  <div className="twitch-status">
                    <strong>Stream-Audio</strong>
                    <span
                      className={`status-pill ${
                        audioStatus?.state === 'playing' ? 'status-ok' : ''
                      }`}
                    >
                      {audioStatus
                        ? audioStatus.state === 'playing'
                          ? 'Spielt im Stream'
                          : audioStatus.state === 'resolving'
                            ? 'Lädt Song…'
                            : audioStatus.state === 'error'
                              ? 'Audiofehler'
                              : 'Bereit (Stille)'
                        : 'Lädt…'}
                    </span>
                  </div>
                  {audioStatus?.state === 'playing' && audioStatus.songTitle && (
                    <p className="muted small">Song im Stream: {audioStatus.songTitle}</p>
                  )}
                  {audioStatus && (
                    <p className="muted small">
                      Audio-Clients: {audioStatus.clients} · yt-dlp:{' '}
                      {audioStatus.ytDlpAvailable ? 'bereit' : 'fehlt'} · FFmpeg:{' '}
                      {audioStatus.ffmpegAvailable ? 'bereit' : 'fehlt'}
                    </p>
                  )}
                  {audioStatus?.lastError && (
                    <p className="form-error small">{audioStatus.lastError}</p>
                  )}
                  {audioStatus && audioStatus.clients === 0 && (
                    <p className="muted small">
                      Der Stream ist noch nicht mit der Audio-Bridge verbunden. Starte den
                      Stream, damit Musik bei Twitch hörbar wird.
                    </p>
                  )}
                  <div className="button-row">
                    <button
                      type="button"
                      className="btn btn-small"
                      disabled={audioTestBusy || !audioStatus?.clients}
                      onClick={() => void handleAudioTest()}
                      title="Kurzen Testton in den Stream senden"
                    >
                      {audioTestBusy ? 'Sende Testton…' : 'Testton senden'}
                    </button>
                  </div>
                  {audioMessage && <p className="muted small">{audioMessage}</p>}
                  <div className="twitch-status">
                    <strong>Chat-Bot</strong>
                    <span
                      className={`status-pill ${
                        twitchStatus?.chat?.joined ? 'status-ok' : ''
                      }`}
                    >
                      {twitchStatus?.chat?.configured
                        ? twitchStatus.chat.joined
                          ? 'Verbunden'
                          : twitchStatus.chat.connected
                            ? 'Verbinde…'
                            : 'Nicht verbunden'
                        : 'Nicht konfiguriert'}
                    </span>
                  </div>
                  {twitchStatus?.chat?.configured && (
                    <p className="muted small">
                      !sr, !queue, !arena &amp; Runden-Links laufen serverseitig weiter
                      {twitchStatus.chat.joined
                        ? ` · ${twitchStatus.chat.commandsHandled} Befehle · ${twitchStatus.chat.messagesSent} Antworten`
                        : ''}
                    </p>
                  )}
                  {twitchStatus?.chat?.lastError && (
                    <p className="form-error small">{twitchStatus.chat.lastError}</p>
                  )}
                  {twitchStatus?.chat?.configured && !twitchStatus.chat.joined && (
                    <p className="muted small">
                      Prüfe Token-Scopes <code>chat:read</code> + <code>chat:edit</code> und ob
                      der Bot-Name zum Token gehört.
                    </p>
                  )}
                  {twitchStatus && !twitchStatus.chat?.configured && (
                    <p className="muted small">
                      Für <code>!sr</code> im Chat setze <code>TWITCH_CHANNEL</code>,{' '}
                      <code>TWITCH_BOT_USERNAME</code> und <code>TWITCH_BOT_OAUTH_TOKEN</code>{' '}
                      (Scopes <code>chat:read</code>, <code>chat:edit</code>).
                    </p>
                  )}
                </div>
              </div>
            </section>

            <MusicQueue
              queue={studio.musicQueue}
              onAdd={studio.queueSong}
              onRemove={studio.deleteSong}
              onPlay={studio.playSong}
            />
          </div>
        </main>

        <aside className="panel properties-panel">
          <div className="panel-header">
            <h2>Eigenschaften</h2>
          </div>
          {selectedElement && activeScene ? (
            <div className="properties-body">
              <div className="properties-title">
                <span className={`source-dot type-${selectedElement.type}`} />
                <strong>{SOURCE_LABELS[selectedElement.type]}</strong>
              </div>
              <div className="field-grid">
                <NumberInput
                  label="X"
                  value={selectedElement.x}
                  min={0}
                  max={STAGE_W - selectedElement.w}
                  onChange={(value) =>
                    patchElement(activeScene.id, selectedElement.id, {
                      x: clamp(value, 0, STAGE_W - selectedElement.w),
                    })
                  }
                />
                <NumberInput
                  label="Y"
                  value={selectedElement.y}
                  min={0}
                  max={STAGE_H - selectedElement.h}
                  onChange={(value) =>
                    patchElement(activeScene.id, selectedElement.id, {
                      y: clamp(value, 0, STAGE_H - selectedElement.h),
                    })
                  }
                />
                <NumberInput
                  label="Breite"
                  value={selectedElement.w}
                  min={40}
                  max={STAGE_W - selectedElement.x}
                  onChange={(value) =>
                    patchElement(activeScene.id, selectedElement.id, {
                      w: clamp(value, 40, STAGE_W - selectedElement.x),
                    })
                  }
                />
                <NumberInput
                  label="Höhe"
                  value={selectedElement.h}
                  min={40}
                  max={STAGE_H - selectedElement.y}
                  onChange={(value) =>
                    patchElement(activeScene.id, selectedElement.id, {
                      h: clamp(value, 40, STAGE_H - selectedElement.y),
                    })
                  }
                />
                <NumberInput
                  label="Rotation °"
                  value={selectedElement.rotation}
                  min={-180}
                  max={180}
                  onChange={(value) =>
                    patchElement(activeScene.id, selectedElement.id, { rotation: value })
                  }
                />
                <NumberInput
                  label="Deckkraft"
                  value={selectedElement.opacity}
                  min={0}
                  max={1}
                  step={0.05}
                  onChange={(value) =>
                    patchElement(activeScene.id, selectedElement.id, {
                      opacity: clamp(value, 0, 1),
                    })
                  }
                />
                <NumberInput
                  label="Ebene"
                  value={selectedElement.zIndex}
                  onChange={(value) =>
                    patchElement(activeScene.id, selectedElement.id, { zIndex: Math.round(value) })
                  }
                />
              </div>
              <div className="checkbox-row">
                <label className="checkbox-label">
                  <input
                    type="checkbox"
                    checked={selectedElement.visible}
                    onChange={(event) =>
                      patchElement(activeScene.id, selectedElement.id, {
                        visible: event.target.checked,
                      })
                    }
                  />
                  Sichtbar
                </label>
                <label className="checkbox-label">
                  <input
                    type="checkbox"
                    checked={selectedElement.locked}
                    onChange={(event) =>
                      patchElement(activeScene.id, selectedElement.id, {
                        locked: event.target.checked,
                      })
                    }
                  />
                  Gesperrt
                </label>
              </div>
              <div className="button-row">
                <button
                  type="button"
                  className="btn btn-small"
                  onClick={() => changeLayer(selectedElement, 'front')}
                >
                  In den Vordergrund
                </button>
                <button
                  type="button"
                  className="btn btn-small"
                  onClick={() => changeLayer(selectedElement, 'back')}
                >
                  In den Hintergrund
                </button>
              </div>

              <div className="panel-divider" />
              <h3>Quelleneinstellungen</h3>
              {selectedElement.type === 'label' && (
                <>
                  <label className="field">
                    <span>Text</span>
                    <input
                      type="text"
                      value={selectedElement.settings.text ?? ''}
                      onChange={(event) => patchSettings(selectedElement, { text: event.target.value })}
                    />
                  </label>
                  <div className="field-grid">
                    <label className="field">
                      <span>Farbe</span>
                      <input
                        type="color"
                        value={selectedElement.settings.color ?? '#ffffff'}
                        onChange={(event) => patchSettings(selectedElement, { color: event.target.value })}
                      />
                    </label>
                    <NumberInput
                      label="Schriftgröße"
                      value={selectedElement.settings.fontSize ?? 48}
                      min={8}
                      max={300}
                      onChange={(value) =>
                        patchSettings(selectedElement, { fontSize: clamp(value, 8, 300) })
                      }
                    />
                  </div>
                </>
              )}
              {(selectedElement.type === 'browser' || selectedElement.type === 'video') && (
                <label className="field">
                  <span>URL</span>
                  <input
                    type="url"
                    placeholder={
                      selectedElement.type === 'video'
                        ? 'YouTube- oder Video-URL'
                        : '/live oder https://...'
                    }
                    value={selectedElement.settings.url ?? ''}
                    onChange={(event) => patchSettings(selectedElement, { url: event.target.value })}
                  />
                </label>
              )}
              {selectedElement.type === 'image' && (
                <>
                  <label className="field">
                    <span>Bild-URL</span>
                    <input
                      type="url"
                      placeholder="https://.../bild.png"
                      value={selectedElement.settings.src ?? ''}
                      onChange={(event) => patchSettings(selectedElement, { src: event.target.value })}
                    />
                  </label>
                  <label className="field">
                    <span>Alt-Text</span>
                    <input
                      type="text"
                      value={selectedElement.settings.text ?? ''}
                      onChange={(event) => patchSettings(selectedElement, { text: event.target.value })}
                    />
                  </label>
                </>
              )}
              {selectedElement.type === 'timer' && (
                <NumberInput
                  label="Sekunden"
                  value={selectedElement.settings.seconds ?? 300}
                  min={1}
                  max={86400}
                  onChange={(value) =>
                    patchSettings(selectedElement, { seconds: clamp(Math.round(value), 1, 86400) })
                  }
                />
              )}
              {selectedElement.type === 'music' && (
                <label className="field">
                  <span>Visualizer-Preset</span>
                  <select
                    value={selectedElement.settings.preset ?? 'bars'}
                    onChange={(event) =>
                      patchSettings(selectedElement, {
                        preset: event.target.value as 'bars' | 'circle' | 'wave',
                      })
                    }
                  >
                    <option value="bars">Balken</option>
                    <option value="circle">Kreis</option>
                    <option value="wave">Welle</option>
                  </select>
                </label>
              )}
              {(selectedElement.type === 'camera' || selectedElement.type === 'screen') && (
                <>
                  <label className="field">
                    <span>Ausrichtung ausgleichen</span>
                    <select
                      value={selectedOrientation}
                      onChange={(event) =>
                        patchSettings(selectedElement, {
                          orientationFix:
                            event.target.value === 'auto'
                              ? undefined
                              : Number(event.target.value),
                        })
                      }
                    >
                      <option value="auto">
                        Automatisch (
                        {automaticOrientation === 270 ? 'iPad: 90° links' : '0°'}
                        )
                      </option>
                      <option value="0">0° – unverändert</option>
                      <option value="270">90° links drehen</option>
                      <option value="90">90° rechts drehen</option>
                      <option value="180">180° drehen</option>
                    </select>
                  </label>
                  <p className="muted small">
                    iPad-Safari liefert den geteilten Bildschirm oft um 90° nach rechts
                    gedreht. „Automatisch“ gleicht das auf dem iPad aus; die Einstellung
                    wirkt vor dem Zuschneiden.
                  </p>
                </>
              )}
              {(selectedElement.type === 'camera' || selectedElement.type === 'screen') &&
                selectedCrop && (
                  <>
                    <div className="panel-divider" />
                    <h3>Ausschnitt (nur Teil der Quelle)</h3>
                    <div className="field-grid">
                      <NumberInput
                        label="X %"
                        value={selectedCrop.x}
                        min={0}
                        max={99}
                        onChange={(value) => updateSelectedCrop({ cropX: value })}
                      />
                      <NumberInput
                        label="Y %"
                        value={selectedCrop.y}
                        min={0}
                        max={99}
                        onChange={(value) => updateSelectedCrop({ cropY: value })}
                      />
                      <NumberInput
                        label="Breite %"
                        value={selectedCrop.w}
                        min={1}
                        max={100}
                        onChange={(value) => updateSelectedCrop({ cropW: value })}
                      />
                      <NumberInput
                        label="Höhe %"
                        value={selectedCrop.h}
                        min={1}
                        max={100}
                        onChange={(value) => updateSelectedCrop({ cropH: value })}
                      />
                    </div>
                    <div className="button-row">
                      <button
                        type="button"
                        className="btn btn-small"
                        onClick={() =>
                          updateSelectedCrop({ cropX: 0, cropY: 0, cropW: 100, cropH: 100 })
                        }
                      >
                        Ausschnitt zurücksetzen
                      </button>
                    </div>
                    <p className="muted small">
                      Mehrere Bildschirm-Quellen in derselben Szene zeigen verschiedene
                      Ausschnitte deines Bildschirms an unterschiedlichen Stellen im Stream.
                    </p>
                  </>
                )}
              {(selectedElement.type === 'camera' ||
                selectedElement.type === 'screen' ||
                selectedElement.type === 'microphone') && (
                <p className="muted small">
                  {selectedElement.type === 'camera'
                    ? `Kamera ist ${cameraStream ? 'aktiv' : 'inaktiv'}.`
                    : selectedElement.type === 'screen'
                      ? `Bildschirmfreigabe ist ${screenStream ? 'aktiv' : 'inaktiv'}.`
                      : `Mikrofon ist ${micActive ? 'aktiv' : 'inaktiv'}.`}{' '}
                  Steuere die Geräte im Mixer.
                </p>
              )}
              {selectedElement.type === 'chat' && (
                <p className="muted small">
                  Zeigt den Twitch-Chat live als Overlay im Stream, sobald Nachrichten
                  eintreffen.
                </p>
              )}

              <div className="button-row">
                <button
                  type="button"
                  className="btn btn-small"
                  onClick={() => duplicateElement(selectedElement)}
                >
                  <Copy size={15} /> Duplizieren
                </button>
                <button
                  type="button"
                  className="btn btn-small btn-danger"
                  onClick={() => removeElement(selectedElement.id)}
                >
                  <Trash2 size={15} /> Löschen
                </button>
              </div>
            </div>
          ) : activeScene ? (
            <div className="properties-body">
              <label className="field">
                <span>Szenenname</span>
                <input
                  type="text"
                  value={activeScene.name}
                  maxLength={100}
                  onChange={(event) =>
                    updateScene(activeScene.id, (scene) => ({
                      ...scene,
                      name: event.target.value,
                    }))
                  }
                />
              </label>
              <p className="muted small">
                Klicke eine Quelle auf der Bühne oder in der Liste an, um sie zu bearbeiten.
                Klicke in die leere Bühne, um die Szeneneinstellungen zu sehen.
              </p>
              <div className="button-row">
                <button
                  type="button"
                  className="btn btn-small"
                  onClick={() => duplicateScene(activeScene.id)}
                >
                  <Copy size={15} /> Szene duplizieren
                </button>
                <button
                  type="button"
                  className="btn btn-small btn-danger"
                  onClick={() => deleteScene(activeScene.id)}
                >
                  <Trash2 size={15} /> Szene löschen
                </button>
              </div>
              <div className="panel-divider" />
              <h3>Shortcuts</h3>
              <ul className="hint-list">
                <li>Pfeiltasten: Quelle verschieben</li>
                <li>Shift + Pfeiltasten: 10 px-Schritte</li>
                <li>Entf: ausgewählte Quelle löschen</li>
              </ul>
            </div>
          ) : (
            <p className="muted">Keine Szene ausgewählt.</p>
          )}
          <button
            type="button"
            className="btn btn-small ghost-btn"
            onClick={() => {
              const fresh = createDefaultScenes()
              commitScenes(fresh)
              setActiveSceneId(fresh[0].id)
              setSelectedElementId('')
            }}
            title="Beispielszenen wiederherstellen"
          >
            <RefreshCw size={14} /> Beispielszenen zurücksetzen
          </button>
        </aside>
      </div>
    </div>
  )
}
