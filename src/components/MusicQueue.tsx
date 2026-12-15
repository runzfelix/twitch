import { useState } from 'react'
import type { FormEvent } from 'react'
import type { Song } from '../types'
import { errorMessage } from '../lib/api'
import { Visualizer } from './Visualizer'
import type { VisualizerPreset } from './Visualizer'

interface MusicQueueProps {
  queue: Song[]
  onAdd: (input: { title?: string; url: string; requestedBy: string }) => Promise<unknown>
  onRemove?: (id: string) => Promise<unknown>
  onPlay?: (id: string) => Promise<unknown>
  defaultRequestedBy?: string
}

export function MusicQueue({
  queue,
  onAdd,
  onRemove,
  onPlay,
  defaultRequestedBy = 'chat',
}: MusicQueueProps) {
  const [url, setUrl] = useState('')
  const [title, setTitle] = useState('')
  const [requestedBy, setRequestedBy] = useState(defaultRequestedBy)
  const [preset, setPreset] = useState<VisualizerPreset>('bars')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault()
    setError('')
    if (!url.trim()) {
      setError('Bitte eine YouTube-URL eingeben.')
      return
    }
    setBusy(true)
    try {
      await onAdd({
        url: url.trim(),
        title: title.trim() || undefined,
        requestedBy: requestedBy.trim() || 'chat',
      })
      setUrl('')
      setTitle('')
    } catch (err) {
      setError(errorMessage(err))
    } finally {
      setBusy(false)
    }
  }

  return (
    <section className="panel music-panel">
      <div className="panel-header">
        <h2>Musik &amp; Visualizer</h2>
        <label className="inline-select">
          <span className="sr-only">Visualizer-Preset</span>
          <select
            value={preset}
            onChange={(event) => setPreset(event.target.value as VisualizerPreset)}
            aria-label="Visualizer-Preset"
          >
            <option value="bars">Balken</option>
            <option value="circle">Kreis</option>
            <option value="wave">Welle</option>
          </select>
        </label>
      </div>
      <Visualizer preset={preset} height={150} />
      <form className="music-form" onSubmit={handleSubmit}>
        <input
          type="url"
          placeholder="https://www.youtube.com/watch?v=..."
          value={url}
          onChange={(event) => setUrl(event.target.value)}
          aria-label="YouTube-URL"
          required
        />
        <input
          type="text"
          placeholder="Titel (optional)"
          value={title}
          onChange={(event) => setTitle(event.target.value)}
          aria-label="Songtitel"
          maxLength={100}
        />
        <div className="music-form-row">
          <input
            type="text"
            placeholder="Angefragt von"
            value={requestedBy}
            onChange={(event) => setRequestedBy(event.target.value)}
            aria-label="Angefragt von"
            maxLength={40}
          />
          <button type="submit" className="btn btn-primary" disabled={busy}>
            {busy ? 'Sende…' : 'Einreihen'}
          </button>
        </div>
        {error && <p className="form-error" role="alert">{error}</p>}
      </form>
      <div className="queue-list">
        {queue.length === 0 && <p className="muted">Noch keine Songs in der Queue.</p>}
        {queue.map((song) => (
          <div key={song.id} className={`queue-item ${song.status === 'playing' ? 'is-playing' : ''}`}>
            <div className="queue-info">
              <span className="queue-title">{song.title}</span>
              <span className="queue-meta">
                von {song.requestedBy} · {song.status === 'playing' ? 'läuft' : 'wartet'}
              </span>
            </div>
            <div className="queue-actions">
              <a href={song.url} target="_blank" rel="noreferrer" className="btn btn-small">
                Öffnen
              </a>
              {onPlay && song.status !== 'playing' && (
                <button type="button" className="btn btn-small" onClick={() => onPlay(song.id)}>
                  Play
                </button>
              )}
              {onRemove && (
                <button
                  type="button"
                  className="btn btn-small btn-danger"
                  onClick={() => onRemove(song.id)}
                >
                  Entfernen
                </button>
              )}
            </div>
          </div>
        ))}
      </div>
    </section>
  )
}
