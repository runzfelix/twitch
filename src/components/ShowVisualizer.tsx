import { useEffect, useRef } from 'react'
import type { ShowTheme } from '../show/themes'

interface ShowVisualizerProps {
  theme: ShowTheme
  energy?: number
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

/**
 * Full-screen, theme-aware live visualizer used by the always-on show page.
 * It is intentionally independent from client-side game state: the server
 * advances the arena, this canvas turns the current game's appearance into a
 * moving background + audio-style spectrum.
 */
export function ShowVisualizer({ theme, energy = 0.55, className = '' }: ShowVisualizerProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null)
  const energyRef = useRef(energy)

  useEffect(() => {
    energyRef.current = Math.min(1.4, Math.max(0.15, energy))
  }, [energy])

  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) return
    const context = canvas.getContext('2d')
    if (!context) return

    const random = seededRandom(theme.index * 977 + 131)
    const stars = Array.from({ length: 72 }, () => ({
      x: random(),
      y: random(),
      size: 0.8 + random() * 2.4,
      speed: 0.015 + random() * 0.055,
      phase: random() * Math.PI * 2,
    }))
    const rain = Array.from({ length: 42 }, () => ({
      x: random(),
      y: random(),
      speed: 0.22 + random() * 0.55,
      length: 0.04 + random() * 0.13,
    }))
    const symbols = ['◆', '●', '▲', '■', '★', '✦', '⬢', '◇', '✧', '◈']

    let width = 0
    let height = 0
    let dpr = 1
    let animationId = 0
    let lastFrameAt = 0

    const resize = () => {
      const rect = canvas.getBoundingClientRect()
      const nextWidth = Math.max(1, Math.round(rect.width))
      const nextHeight = Math.max(1, Math.round(rect.height))
      const device = typeof window === 'undefined' ? 1 : window.devicePixelRatio || 1
      const maxDimension = Math.max(nextWidth, nextHeight)
      dpr = Math.max(0.5, Math.min(1.5, device, 2400 / Math.max(1, maxDimension)))
      if (nextWidth === width && nextHeight === height && canvas.width > 0) return
      width = nextWidth
      height = nextHeight
      canvas.width = Math.round(width * dpr)
      canvas.height = Math.round(height * dpr)
      context.setTransform(dpr, 0, 0, dpr, 0, 0)
    }

    resize()
    const observer =
      typeof ResizeObserver !== 'undefined' ? new ResizeObserver(resize) : null
    observer?.observe(canvas)
    if (!observer) window.addEventListener('resize', resize)

    const drawPattern = (time: number, pulse: number) => {
      const cx = width / 2
      const cy = height / 2
      const accent = theme.accent
      const accent2 = theme.accent2
      const accent3 = theme.accent3

      context.save()
      switch (theme.pattern) {
        case 'grid': {
          context.lineWidth = 1
          const step = Math.max(42, width / 22)
          const offset = (time * 18) % step
          for (let x = -step + offset; x < width + step; x += step) {
            context.strokeStyle = `${accent}22`
            context.beginPath()
            context.moveTo(x, 0)
            context.lineTo(x + (x - cx) * 0.18, height)
            context.stroke()
          }
          for (let y = -step + offset * 0.6; y < height + step; y += step) {
            context.strokeStyle = `${accent2}20`
            context.beginPath()
            context.moveTo(0, y)
            context.lineTo(width, y + Math.sin(time + y * 0.004) * 8)
            context.stroke()
          }
          context.fillStyle = `${accent}14`
          for (let i = 0; i < 5; i += 1) {
            const px = ((i * 0.21 + time * 0.035) % 1) * width
            const py = ((i * 0.37 + time * 0.025) % 1) * height
            context.beginPath()
            context.arc(px, py, 90 + pulse * 16, 0, Math.PI * 2)
            context.fill()
          }
          break
        }
        case 'rings': {
          for (let i = 0; i < 10; i += 1) {
            const progress = ((time * 0.13 + i / 10) % 1 + 1) % 1
            const radius = progress * Math.max(width, height) * 0.62
            context.strokeStyle = i % 2 === 0 ? `${accent}${Math.round((1 - progress) * 90 + 25).toString(16).padStart(2, '0')}` : `${accent2}30`
            context.lineWidth = 2 + (1 - progress) * 5
            context.beginPath()
            context.arc(cx, cy, radius + Math.sin(time * 1.4 + i) * 7, 0, Math.PI * 2)
            context.stroke()
          }
          break
        }
        case 'bars': {
          const count = 44
          const barWidth = width / count
          for (let i = 0; i < count; i += 1) {
            const wave = 0.5 + 0.5 * Math.sin(time * 1.7 + i * 0.55)
            const wave2 = 0.5 + 0.5 * Math.sin(time * 0.8 + i * 0.23 + 1.7)
            const h = (0.12 + (wave * 0.55 + wave2 * 0.33) * pulse) * height * 0.52
            const gradient = context.createLinearGradient(0, height - h, 0, height)
            gradient.addColorStop(0, `${accent}aa`)
            gradient.addColorStop(1, `${accent2}08`)
            context.fillStyle = gradient
            context.fillRect(i * barWidth + 2, height - h, barWidth - 4, h)
            context.fillStyle = `${accent2}18`
            context.fillRect(i * barWidth + 2, 0, barWidth - 4, h * 0.35)
          }
          break
        }
        case 'waves': {
          for (let layer = 0; layer < 5; layer += 1) {
            context.beginPath()
            for (let x = 0; x <= width; x += 14) {
              const n = x / width
              const y =
                cy +
                Math.sin(n * Math.PI * (3 + layer * 0.7) + time * (0.9 + layer * 0.22)) *
                  (34 + layer * 18) *
                  pulse +
                Math.sin(n * 19 + time * 1.6 + layer) * 12
              if (x === 0) context.moveTo(x, y)
              else context.lineTo(x, y)
            }
            context.strokeStyle = layer % 2 === 0 ? `${accent}55` : `${accent3}40`
            context.lineWidth = 2 + layer
            context.stroke()
          }
          break
        }
        case 'stars': {
          for (const star of stars) {
            const x = ((star.x + time * star.speed) % 1) * width
            const y = ((star.y + time * star.speed * 0.45) % 1) * height
            const twinkle = 0.45 + 0.55 * Math.sin(time * 2.2 + star.phase)
            context.fillStyle = star.phase % 2 < 1 ? `${accent}${Math.round(70 + twinkle * 120).toString(16).padStart(2, '0')}` : `${accent2}88`
            context.beginPath()
            context.arc(x, y, star.size * (0.7 + twinkle * 0.5), 0, Math.PI * 2)
            context.fill()
          }
          break
        }
        case 'orbit': {
          context.translate(cx, cy)
          for (let i = 0; i < 7; i += 1) {
            const rx = Math.min(width, height) * (0.14 + i * 0.085)
            const ry = rx * (0.42 + 0.1 * Math.sin(time * 0.4 + i))
            const angle = time * (0.22 + i * 0.035) + i * 0.8
            context.strokeStyle = i % 2 === 0 ? `${accent}35` : `${accent2}2c`
            context.lineWidth = 1.5
            context.beginPath()
            context.ellipse(0, 0, rx, ry, angle, 0, Math.PI * 2)
            context.stroke()
            const dotX = Math.cos(angle * 1.5) * rx
            const dotY = Math.sin(angle * 1.5) * ry
            context.fillStyle = i % 2 === 0 ? accent : accent3
            context.beginPath()
            context.arc(dotX, dotY, 4 + pulse * 3, 0, Math.PI * 2)
            context.fill()
          }
          break
        }
        case 'diamonds': {
          const size = Math.max(54, width / 18)
          const columns = Math.ceil(width / size) + 2
          const rows = Math.ceil(height / size) + 2
          for (let row = 0; row < rows; row += 1) {
            for (let col = 0; col < columns; col += 1) {
              const x = (col - 1) * size + (row % 2) * size * 0.5
              const y = (row - 1) * size
              const wave = 0.5 + 0.5 * Math.sin(time * 1.1 + row * 0.5 + col * 0.35)
              const r = size * (0.12 + wave * 0.22) * pulse
              context.save()
              context.translate(x, y)
              context.rotate(Math.PI / 4 + time * 0.14 + row * 0.15)
              context.strokeStyle = (row + col) % 2 === 0 ? `${accent}48` : `${accent2}40`
              context.lineWidth = 2
              context.strokeRect(-r, -r, r * 2, r * 2)
              context.restore()
            }
          }
          break
        }
        case 'triangles': {
          const size = Math.max(48, width / 20)
          for (let row = 0; row * size * 0.86 < height + size; row += 1) {
            for (let col = -1; col * size < width + size; col += 1) {
              const x = col * size + (row % 2) * size * 0.5
              const y = row * size * 0.86
              const wave = 0.5 + 0.5 * Math.sin(time * 1.2 + col * 0.4 + row * 0.55)
              context.fillStyle = (row + col) % 3 === 0 ? `${accent}22` : (row + col) % 3 === 1 ? `${accent2}18` : `${accent3}14`
              context.beginPath()
              context.moveTo(x, y - size * (0.25 + wave * 0.25))
              context.lineTo(x + size * 0.5, y + size * 0.45)
              context.lineTo(x - size * 0.5, y + size * 0.45)
              context.closePath()
              context.fill()
              context.strokeStyle = `${accent}22`
              context.lineWidth = 1
              context.stroke()
            }
          }
          break
        }
        case 'rain': {
          for (const drop of rain) {
            const x = drop.x * width
            const y = ((drop.y + time * drop.speed) % 1.2 - 0.1) * height
            const length = drop.length * height
            const gradient = context.createLinearGradient(x, y - length, x, y)
            gradient.addColorStop(0, `${accent}00`)
            gradient.addColorStop(0.5, `${accent}70`)
            gradient.addColorStop(1, `${accent3}00`)
            context.strokeStyle = gradient
            context.lineWidth = 1.5
            context.beginPath()
            context.moveTo(x, y - length)
            context.lineTo(x, y)
            context.stroke()
            if (Math.floor(drop.x * 40) % 7 === 0) {
              context.fillStyle = `${accent2}50`
              context.font = '18px ui-monospace, monospace'
              context.fillText(symbols[Math.floor(drop.x * symbols.length) % symbols.length], x + 4, y)
            }
          }
          break
        }
        case 'tunnel': {
          context.translate(cx, cy)
          for (let i = 0; i < 14; i += 1) {
            const progress = ((time * 0.16 + i / 14) % 1 + 1) % 1
            const scale = Math.max(0.03, progress)
            const rectW = width * scale
            const rectH = height * scale
            context.save()
            context.rotate(time * 0.08 + i * 0.13)
            context.strokeStyle = i % 2 === 0 ? `${accent}50` : `${accent2}38`
            context.lineWidth = 1.5 + (1 - progress) * 3
            context.strokeRect(-rectW / 2, -rectH / 2, rectW, rectH)
            context.restore()
          }
          break
        }
      }
      context.restore()
    }

    const drawSpectrum = (time: number, pulse: number) => {
      const bars = 72
      const gap = Math.max(2, width * 0.0018)
      const barWidth = (width - gap * (bars + 1)) / bars
      const baseY = height - Math.max(18, height * 0.025)
      for (let i = 0; i < bars; i += 1) {
        const normalized = i / bars
        const envelope = Math.sin(normalized * Math.PI)
        const wave =
          0.5 +
          0.28 * Math.sin(time * 2.4 + i * 0.43) +
          0.16 * Math.sin(time * 4.1 + i * 0.91) +
          0.12 * Math.sin(time * 1.2 + i * 0.17)
        const barHeight = Math.max(
          3,
          (0.05 + envelope * wave * 0.16 * pulse) * height,
        )
        const x = gap + i * (barWidth + gap)
        const y = baseY - barHeight
        const gradient = context.createLinearGradient(0, y, 0, baseY)
        gradient.addColorStop(0, theme.accent3)
        gradient.addColorStop(0.55, theme.accent)
        gradient.addColorStop(1, `${theme.accent2}55`)
        context.fillStyle = gradient
        context.globalAlpha = 0.72
        context.fillRect(x, y, barWidth, barHeight)
        context.globalAlpha = 0.44
        context.fillStyle = gradient
        context.fillRect(x, baseY, barWidth, Math.min(barHeight * 0.32, height * 0.06))
      }
      context.globalAlpha = 1
    }

    const draw = (now: number) => {
      // OBS/Chromium capture runs at 30 fps; matching that keeps software
      // rendering CPU usage on the rendering server low without looking choppy.
      if (now - lastFrameAt < 1000 / 30) {
        animationId = requestAnimationFrame(draw)
        return
      }
      lastFrameAt = now
      if (width <= 0 || height <= 0) {
        animationId = requestAnimationFrame(draw)
        return
      }
      const time = now / 1000
      const energyValue = energyRef.current
      const pulse = 0.72 + 0.28 * Math.sin(time * 1.9) + (energyValue - 0.55) * 0.35

      const background = context.createLinearGradient(0, 0, width, height)
      background.addColorStop(0, theme.bgFrom)
      background.addColorStop(0.55, theme.bgTo)
      background.addColorStop(1, theme.bgFrom)
      context.fillStyle = background
      context.fillRect(0, 0, width, height)

      const glowX = width * (0.5 + 0.28 * Math.sin(time * 0.27))
      const glowY = height * (0.48 + 0.22 * Math.cos(time * 0.21))
      const glow = context.createRadialGradient(
        glowX,
        glowY,
        0,
        glowX,
        glowY,
        Math.max(width, height) * 0.72,
      )
      glow.addColorStop(0, theme.glow)
      glow.addColorStop(0.55, `${theme.accent}14`)
      glow.addColorStop(1, 'rgba(0,0,0,0)')
      context.fillStyle = glow
      context.fillRect(0, 0, width, height)

      drawPattern(time, Math.max(0.35, pulse))
      drawSpectrum(time, Math.max(0.2, pulse * energyValue))

      const vignette = context.createRadialGradient(
        width / 2,
        height / 2,
        Math.min(width, height) * 0.28,
        width / 2,
        height / 2,
        Math.max(width, height) * 0.78,
      )
      vignette.addColorStop(0, 'rgba(0,0,0,0)')
      vignette.addColorStop(1, 'rgba(0,0,0,0.42)')
      context.fillStyle = vignette
      context.fillRect(0, 0, width, height)

      animationId = requestAnimationFrame(draw)
    }

    animationId = requestAnimationFrame(draw)
    return () => {
      cancelAnimationFrame(animationId)
      observer?.disconnect()
      if (!observer) window.removeEventListener('resize', resize)
    }
  }, [theme])

  return (
    <canvas
      ref={canvasRef}
      className={`show-visualizer ${className}`}
      aria-hidden="true"
    />
  )
}
