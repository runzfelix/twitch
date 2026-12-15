import { useEffect, useRef, useState } from 'react'
import { api, errorMessage } from '../lib/api'

interface TwitchCallbackPageProps {
  navigate: (to: string) => void
}

function readInitialState() {
  const params = new URLSearchParams(window.location.search)
  const twitchError = params.get('error')
  const code = params.get('code')
  if (twitchError) {
    return {
      status: 'error' as const,
      message: `Twitch hat die Anmeldung abgelehnt: ${twitchError}`,
      code: '',
    }
  }
  if (!code) {
    return {
      status: 'error' as const,
      message: 'Kein Autorisierungscode von Twitch erhalten.',
      code: '',
    }
  }
  return {
    status: 'working' as const,
    message: 'Twitch-Anmeldung wird abgeschlossen…',
    code,
  }
}

export function TwitchCallbackPage({ navigate }: TwitchCallbackPageProps) {
  const [initial] = useState(readInitialState)
  const [status, setStatus] = useState<'working' | 'done' | 'error'>(initial.status)
  const [message, setMessage] = useState(initial.message)
  const startedRef = useRef(false)

  useEffect(() => {
    if (!initial.code || startedRef.current) return
    startedRef.current = true
    const redirectUri = `${window.location.origin}/twitch/callback`
    api
      .twitchCallback(initial.code, redirectUri)
      .then(() => {
        setStatus('done')
        setMessage('Twitch wurde erfolgreich verbunden. Du kannst zum Studio zurückkehren.')
      })
      .catch((error) => {
        setStatus('error')
        setMessage(errorMessage(error))
      })
  }, [initial.code])

  return (
    <div className="page">
      <section className="panel twitch-callback">
        <h1>Twitch-Anmeldung</h1>
        <p className={status === 'error' ? 'form-error' : status === 'done' ? 'form-info' : 'muted'}>
          {message}
        </p>
        <div className="button-row">
          <button type="button" className="btn btn-primary" onClick={() => navigate('/')}>
            Zurück zum Studio
          </button>
        </div>
      </section>
    </div>
  )
}
