import { useEffect, useRef } from 'react'

export type VisualizerPreset = 'bars' | 'circle' | 'wave'

interface VisualizerProps {
  preset?: VisualizerPreset
  height?: number
  className?: string
}

export function Visualizer({ preset = 'bars', height = 180, className = '' }: VisualizerProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null)

  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) return
    const context = canvas.getContext('2d')
    if (!context) return
    const width = 640
    const canvasHeight = 220
    canvas.width = width
    canvas.height = canvasHeight
    let frame = 0
    let animationId = 0

    const draw = () => {
      frame += 1
      const time = frame / 60
      context.clearRect(0, 0, width, canvasHeight)
      const gradient = context.createLinearGradient(0, 0, width, canvasHeight)
      gradient.addColorStop(0, '#0e0e13')
      gradient.addColorStop(1, '#191226')
      context.fillStyle = gradient
      context.fillRect(0, 0, width, canvasHeight)

      context.lineWidth = 3
      if (preset === 'circle') {
        const cx = width / 2
        const cy = canvasHeight / 2
        const bars = 72
        for (let i = 0; i < bars; i += 1) {
          const angle = (i / bars) * Math.PI * 2 + time * 0.15
          const amplitude =
            0.35 +
            0.25 * Math.sin(time * 2.1 + i * 0.35) +
            0.15 * Math.sin(time * 3.4 + i * 0.7)
          const inner = 42
          const outer = inner + Math.max(6, amplitude * 68)
          const x1 = cx + Math.cos(angle) * inner
          const y1 = cy + Math.sin(angle) * inner
          const x2 = cx + Math.cos(angle) * outer
          const y2 = cy + Math.sin(angle) * outer
          context.strokeStyle = `hsl(${(i * 4 + time * 30) % 360} 90% 66%)`
          context.beginPath()
          context.moveTo(x1, y1)
          context.lineTo(x2, y2)
          context.stroke()
        }
        context.fillStyle = 'rgba(145, 70, 255, 0.25)'
        context.beginPath()
        context.arc(cx, cy, 34 + Math.sin(time * 3) * 4, 0, Math.PI * 2)
        context.fill()
      } else if (preset === 'wave') {
        for (let layer = 0; layer < 4; layer += 1) {
          context.strokeStyle = `hsla(${265 + layer * 22}, 90%, ${62 + layer * 5}%, ${0.85 - layer * 0.15})`
          context.beginPath()
          for (let x = 0; x <= width; x += 8) {
            const normalized = x / width
            const y =
              canvasHeight / 2 +
              Math.sin(normalized * Math.PI * (4 + layer) + time * (2 + layer * 0.4)) *
                (18 + layer * 8) +
              Math.sin(normalized * 17 + time * 1.7 + layer) * 9
            if (x === 0) context.moveTo(x, y)
            else context.lineTo(x, y)
          }
          context.stroke()
        }
      } else {
        const bars = 48
        const gap = 4
        const barWidth = (width - gap * (bars + 1)) / bars
        for (let i = 0; i < bars; i += 1) {
          const base =
            0.28 +
            0.3 * Math.sin(time * 2.2 + i * 0.4) +
            0.22 * Math.sin(time * 3.7 + i * 0.9) +
            0.1 * Math.sin(time * 5.3 + i * 0.2)
          const barHeight = Math.max(8, base * (canvasHeight - 30))
          const x = gap + i * (barWidth + gap)
          const y = canvasHeight - barHeight - 8
          const barGradient = context.createLinearGradient(0, y, 0, canvasHeight)
          barGradient.addColorStop(0, `hsl(${(270 + i * 3 + time * 20) % 360} 92% 70%)`)
          barGradient.addColorStop(1, '#5b2bd6')
          context.fillStyle = barGradient
          context.beginPath()
          const radius = Math.min(barWidth / 2, 4)
          context.roundRect(x, y, barWidth, barHeight, [radius, radius, 2, 2])
          context.fill()
        }
      }

      animationId = requestAnimationFrame(draw)
    }

    animationId = requestAnimationFrame(draw)
    return () => cancelAnimationFrame(animationId)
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
