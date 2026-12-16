import { useEffect, useRef } from 'react'

export type VisualizerPreset = 'bars' | 'circle' | 'wave'

interface VisualizerProps {
  preset?: VisualizerPreset
  height?: number
  className?: string
}

function seededRandom(seed: number) {
  let value = seed >>> 0
  return () => {
    value = (value + 0x6d2b79f5) >>> 0
    let t = value
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

export function Visualizer({ preset = 'bars', height = 180, className = '' }: VisualizerProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null)

  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) return
    const context = canvas.getContext('2d')
    if (!context) return

    const random = seededRandom(9137)
    const stars = Array.from({ length: 42 }, () => ({
      x: random(),
      y: random(),
      size: 0.7 + random() * 1.8,
      phase: random() * Math.PI * 2,
      speed: 0.3 + random() * 0.8,
    }))

    let width = 640
    let heightPx = 220
    let animationId = 0

    const resize = () => {
      const rect = canvas.getBoundingClientRect()
      const nextWidth = Math.max(320, Math.round(rect.width))
      const nextHeight = Math.max(120, Math.round(rect.height))
      const dpr = Math.min(2, typeof window === 'undefined' ? 1 : window.devicePixelRatio || 1)
      if (nextWidth === width && nextHeight === heightPx && canvas.width > 0) return
      width = nextWidth
      heightPx = nextHeight
      canvas.width = Math.round(width * dpr)
      canvas.height = Math.round(heightPx * dpr)
      context.setTransform(dpr, 0, 0, dpr, 0, 0)
    }

    resize()
    const observer =
      typeof ResizeObserver !== 'undefined' ? new ResizeObserver(resize) : null
    observer?.observe(canvas)
    if (!observer) window.addEventListener('resize', resize)

    const drawBackground = (time: number) => {
      const gradient = context.createLinearGradient(0, 0, width, heightPx)
      gradient.addColorStop(0, '#08080f')
      gradient.addColorStop(0.55, '#120d22')
      gradient.addColorStop(1, '#0b0b16')
      context.fillStyle = gradient
      context.fillRect(0, 0, width, heightPx)

      const glowX = width * (0.5 + 0.3 * Math.sin(time * 0.35))
      const glowY = heightPx * (0.5 + 0.28 * Math.cos(time * 0.28))
      const glow = context.createRadialGradient(glowX, glowY, 0, glowX, glowY, width * 0.5)
      glow.addColorStop(0, 'rgba(145, 70, 255, 0.24)')
      glow.addColorStop(0.5, 'rgba(56, 189, 248, 0.08)')
      glow.addColorStop(1, 'rgba(0, 0, 0, 0)')
      context.fillStyle = glow
      context.fillRect(0, 0, width, heightPx)

      for (const star of stars) {
        const alpha = 0.25 + 0.55 * (0.5 + 0.5 * Math.sin(time * 2 * star.speed + star.phase))
        context.fillStyle = `rgba(196, 181, 253, ${alpha.toFixed(3)})`
        context.beginPath()
        context.arc(star.x * width, star.y * heightPx, star.size, 0, Math.PI * 2)
        context.fill()
      }
    }

    const drawBars = (time: number) => {
      const bars = Math.max(32, Math.min(72, Math.floor(width / 14)))
      const gap = Math.max(2, width / 360)
      const barWidth = (width - gap * (bars + 1)) / bars
      for (let i = 0; i < bars; i += 1) {
        const normalized = i / bars
        const envelope = 0.45 + 0.55 * Math.sin(normalized * Math.PI)
        const base =
          0.24 +
          0.28 * Math.sin(time * 2.4 + i * 0.36) +
          0.18 * Math.sin(time * 3.9 + i * 0.83) +
          0.1 * Math.sin(time * 1.1 + i * 0.19)
        const barHeight = Math.max(4, base * envelope * (heightPx - 26))
        const x = gap + i * (barWidth + gap)
        const y = heightPx - barHeight - 8
        const hue = (262 + i * 3.4 + time * 26) % 360
        const gradient = context.createLinearGradient(0, y, 0, heightPx)
        gradient.addColorStop(0, `hsl(${hue} 96% 74%)`)
        gradient.addColorStop(0.55, `hsl(${(hue + 24) % 360} 92% 62%)`)
        gradient.addColorStop(1, '#4c1d95')
        context.save()
        context.shadowColor = `hsla(${hue}, 95%, 65%, 0.55)`
        context.shadowBlur = 10
        context.fillStyle = gradient
        context.beginPath()
        const radius = Math.min(barWidth / 2, 4)
        context.roundRect(x, y, barWidth, barHeight, [radius, radius, 2, 2])
        context.fill()
        context.restore()
        context.fillStyle = `hsla(${hue}, 100%, 82%, 0.75)`
        context.fillRect(x, Math.max(4, y - 4), barWidth, 2)
        context.fillStyle = `hsla(${(hue + 30) % 360}, 95%, 65%, 0.16)`
        context.fillRect(x, heightPx - barHeight * 0.34, barWidth, barHeight * 0.2)
      }
    }

    const drawCircle = (time: number) => {
      const cx = width / 2
      const cy = heightPx / 2
      const radius = Math.min(width, heightPx) * 0.16
      const bars = 84
      context.save()
      context.translate(cx, cy)
      context.shadowBlur = 12
      for (let i = 0; i < bars; i += 1) {
        const angle = (i / bars) * Math.PI * 2 + time * 0.16
        const amplitude =
          0.34 +
          0.26 * Math.sin(time * 2.1 + i * 0.35) +
          0.16 * Math.sin(time * 3.5 + i * 0.72) +
          0.08 * Math.sin(time * 5.2 + i * 0.2)
        const inner = radius + 6
        const outer = inner + Math.max(5, amplitude * radius * 1.75)
        const hue = (i * 4.2 + time * 34) % 360
        context.strokeStyle = `hsl(${hue} 95% 68%)`
        context.shadowColor = `hsla(${hue}, 95%, 65%, 0.6)`
        context.lineWidth = Math.max(2, width / 230)
        context.beginPath()
        context.moveTo(Math.cos(angle) * inner, Math.sin(angle) * inner)
        context.lineTo(Math.cos(angle) * outer, Math.sin(angle) * outer)
        context.stroke()
      }
      context.restore()

      const orb = context.createRadialGradient(cx, cy, 2, cx, cy, radius)
      orb.addColorStop(0, 'rgba(233, 213, 255, 0.95)')
      orb.addColorStop(0.35, 'rgba(145, 70, 255, 0.72)')
      orb.addColorStop(1, 'rgba(76, 29, 149, 0.08)')
      context.fillStyle = orb
      context.beginPath()
      context.arc(cx, cy, radius * (0.86 + Math.sin(time * 3.1) * 0.06), 0, Math.PI * 2)
      context.fill()
      context.strokeStyle = 'rgba(181, 133, 255, 0.55)'
      context.lineWidth = 2
      context.beginPath()
      context.arc(cx, cy, radius * 1.12, time * 0.6, time * 0.6 + Math.PI * 1.35)
      context.stroke()
    }

    const drawWave = (time: number) => {
      for (let layer = 0; layer < 5; layer += 1) {
        const points: Array<[number, number]> = []
        for (let x = 0; x <= width; x += 8) {
          const normalized = x / width
          const y =
            heightPx / 2 +
            Math.sin(normalized * Math.PI * (3 + layer * 0.8) + time * (1.5 + layer * 0.35)) *
              (heightPx * (0.1 + layer * 0.025)) +
            Math.sin(normalized * 17 + time * 2.1 + layer) * (heightPx * 0.035)
          points.push([x, y])
        }
        context.save()
        context.beginPath()
        points.forEach(([x, y], index) => {
          if (index === 0) context.moveTo(x, y)
          else context.lineTo(x, y)
        })
        context.strokeStyle = `hsla(${262 + layer * 21 + Math.sin(time + layer) * 8}, 95%, ${64 + layer * 4}%, ${0.86 - layer * 0.12})`
        context.shadowColor = `hsla(${262 + layer * 21}, 95%, 62%, 0.6)`
        context.shadowBlur = 14
        context.lineWidth = Math.max(2, 4 - layer * 0.4)
        context.stroke()
        context.restore()
        context.lineTo(width, heightPx)
        context.lineTo(0, heightPx)
        context.closePath()
        const fill = context.createLinearGradient(0, heightPx * 0.3, 0, heightPx)
        fill.addColorStop(0, `hsla(${262 + layer * 21}, 92%, 60%, 0.11)`)
        fill.addColorStop(1, 'rgba(0,0,0,0)')
        context.fillStyle = fill
        context.fill()
      }
    }

    const draw = (now: number) => {
      const time = now / 1000
      drawBackground(time)
      if (preset === 'circle') drawCircle(time)
      else if (preset === 'wave') drawWave(time)
      else drawBars(time)
      animationId = requestAnimationFrame(draw)
    }

    animationId = requestAnimationFrame(draw)
    return () => {
      cancelAnimationFrame(animationId)
      observer?.disconnect()
      if (!observer) window.removeEventListener('resize', resize)
    }
  }, [preset])

  return (
    <canvas
      ref={canvasRef}
      className={`visualizer-canvas ${className}`}
      style={{ height, width: '100%' }}
      role="img"
      aria-label={`Audio-Visualizer (${preset})`}
    />
  )
}
