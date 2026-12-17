import test from 'node:test'
import assert from 'node:assert/strict'
import { chmodSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { createConnection } from 'node:net'
import os from 'node:os'
import path from 'node:path'
import { AudioService } from '../audio.ts'
import type { Song } from '../src/types.ts'

function writeScript(dir: string, name: string, content: string) {
  const file = path.join(dir, name)
  writeFileSync(file, content, 'utf8')
  chmodSync(file, 0o755)
  return file
}

function sleep(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

test('AudioService resolves a song, streams PCM and reports completion', async () => {
  const tempDir = mkdtempSync(path.join(os.tmpdir(), 'twitch-audio-test-'))
  const ytDlp = writeScript(
    tempDir,
    'fake-ytdlp',
    `#!/bin/sh
out=""
while [ "$#" -gt 0 ]; do
  if [ "$1" = "-o" ]; then out="$2"; shift 2; else shift; fi
done
out=$(printf '%s' "$out" | sed 's/%(ext)s/m4a/g')
printf 'fake-audio-file' > "$out"
exit 0
`,
  )
  const ffmpeg = writeScript(
    tempDir,
    'fake-ffmpeg',
    `#!/bin/sh
printf 'AUDIO_TEST_PCM'
sleep 0.2
exit 0
`,
  )
  const song: Song = {
    id: 'song-1',
    title: 'Test Song',
    url: 'https://youtu.be/test',
    requestedBy: 'tester',
    status: 'playing',
  }
  let finished = ''
  const service = new AudioService({
    getCurrentSong: () => song,
    onSongFinished: (songId) => {
      finished = songId
    },
    ytDlpBin: ytDlp,
    ffmpegBin: ffmpeg,
    log: () => undefined,
  })
  const url = await service.start()
  assert.match(url, /^tcp:\/\/127\.0\.0\.1:\d+$/)
  const port = Number(new URL(url).port)
  const client = createConnection({ host: '127.0.0.1', port })
  const chunks: Buffer[] = []
  client.on('data', (chunk) => chunks.push(chunk))
  try {
    const deadline = Date.now() + 4000
    while (Date.now() < deadline) {
      const received = Buffer.concat(chunks)
      if (received.includes(Buffer.from('AUDIO_TEST_PCM')) && finished === song.id) break
      await sleep(40)
    }
    const received = Buffer.concat(chunks)
    assert.ok(received.includes(Buffer.from('AUDIO_TEST_PCM')))
    assert.equal(finished, song.id)
    assert.equal(service.getStatus().songId, song.id)
    assert.equal(service.getStatus().state, 'idle')
    assert.equal(service.getStatus().ytDlpAvailable, true)
    assert.equal(service.getStatus().ffmpegAvailable, true)
    const tone = service.playTestTone(1)
    assert.equal(tone.ok, true)
  } finally {
    client.destroy()
    service.close()
    rmSync(tempDir, { recursive: true, force: true })
  }
})

test('AudioService reports a clear error when yt-dlp fails', async () => {
  const tempDir = mkdtempSync(path.join(os.tmpdir(), 'twitch-audio-error-'))
  const ytDlp = writeScript(
    tempDir,
    'fake-ytdlp-fail',
    `#!/bin/sh
echo "ERROR: Video unavailable" >&2
exit 1
`,
  )
  const ffmpeg = writeScript(tempDir, 'fake-ffmpeg-ok', '#!/bin/sh\nexit 0\n')
  const song: Song = {
    id: 'song-2',
    title: 'Broken Song',
    url: 'https://youtu.be/broken',
    requestedBy: 'tester',
    status: 'playing',
  }
  const service = new AudioService({
    getCurrentSong: () => song,
    ytDlpBin: ytDlp,
    ffmpegBin: ffmpeg,
    log: () => undefined,
  })
  const url = await service.start()
  const port = Number(new URL(url).port)
  const client = createConnection({ host: '127.0.0.1', port })
  client.on('error', () => undefined)
  try {
    const deadline = Date.now() + 3000
    while (Date.now() < deadline && service.getStatus().state !== 'error') {
      await sleep(40)
    }
    const status = service.getStatus()
    assert.equal(status.state, 'error')
    assert.match(status.lastError ?? '', /Song konnte nicht geladen werden/)
    service.retry()
    assert.equal(service.getStatus().state, 'resolving')
  } finally {
    client.destroy()
    service.close()
    rmSync(tempDir, { recursive: true, force: true })
  }
})
