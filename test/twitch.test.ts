import test from 'node:test'
import assert from 'node:assert/strict'
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import {
  TwitchChatBot,
  buildRoundAnnouncement,
  normalizeChannel,
  normalizeTwitchToken,
  parseChatCommand,
  parseIrcLine,
  sanitizeChatMessage,
} from '../twitchChat.ts'
import { TwitchStreamer } from '../streamer.ts'

test('twitch chat helpers normalize channels, tokens and messages', () => {
  assert.equal(normalizeChannel(' #MyChannel '), 'mychannel')
  assert.equal(normalizeChannel('##Test'), 'test')
  assert.equal(normalizeTwitchToken('oauth:abc123'), 'abc123')
  assert.equal(normalizeTwitchToken(' abc123 '), 'abc123')
  assert.equal(sanitizeChatMessage('  hallo\r\nwelt  '), 'hallo welt')
  assert.equal(sanitizeChatMessage('x'.repeat(600)).length, 450)
})

test('parseIrcLine parses tags, prefix, command and trailing text', () => {
  const message = parseIrcLine(
    '@badge-info=;display-name=Some\\sUser;login=someuser :someuser!someuser@someuser.tmi.twitch.tv PRIVMSG #channel :!sr https://youtu.be/abc',
  )
  assert.ok(message)
  assert.equal(message?.command, 'PRIVMSG')
  assert.equal(message?.nick, 'someuser')
  assert.equal(message?.tags['display-name'], 'Some User')
  assert.equal(message?.tags.login, 'someuser')
  assert.deepEqual(message?.params, ['#channel'])
  assert.equal(message?.trailing, '!sr https://youtu.be/abc')
  assert.equal(parseIrcLine(''), null)
})

test('parseChatCommand handles known shape and rejects non-commands', () => {
  assert.deepEqual(parseChatCommand('!sr https://youtu.be/abc'), {
    command: 'sr',
    args: ['https://youtu.be/abc'],
  })
  assert.deepEqual(parseChatCommand('  !QUEUE  '), { command: 'queue', args: [] })
  assert.equal(parseChatCommand('hallo'), null)
  assert.equal(parseChatCommand('!'), null)
})

test('buildRoundAnnouncement builds a compact round message with arena and lobby links', () => {
  const message = buildRoundAnnouncement({
    round: 7,
    gameName: 'Snake',
    gameIndex: 2,
    gameCount: 50,
    publicUrl: 'https://example.test/',
  })
  assert.ok(message.includes('Runde 7'))
  assert.ok(message.includes('3/50'))
  assert.ok(message.includes('Snake'))
  assert.ok(message.includes('https://example.test/live'))
  assert.ok(message.includes('https://example.test/lobby'))
})

test('TwitchChatBot reports status and answers chat commands', async () => {
  const replies: string[] = []
  const incoming: Array<{ name: string; text: string }> = []
  const bot = new TwitchChatBot({
    channel: '#testchannel',
    username: 'botuser',
    token: 'oauth:test-token',
    publicUrl: 'https://example.test',
    onMessage: (message) => incoming.push(message),
    onSongRequest: async ({ url, requestedBy }) => ({
      ok: true,
      message: `queued ${url} for ${requestedBy}`,
    }),
    getQueueSummary: () => ({
      playing: {
        id: '1',
        title: 'Song A',
        url: 'https://youtu.be/a',
        requestedBy: 'Alice',
        status: 'playing',
      },
      upcoming: [],
    }),
  })
  assert.equal(bot.configured, true)
  assert.equal(bot.getStatus().connected, false)
  bot.sendMessage = (message: string) => {
    replies.push(message)
    return true
  }

  const internals = bot as unknown as { handleData(chunk: string): void }
  internals.handleData(
    '@display-name=Viewer;login=viewer :viewer!viewer@viewer.tmi.twitch.tv PRIVMSG #testchannel :!sr https://youtu.be/abc\r\n',
  )
  internals.handleData(
    '@display-name=Viewer;login=viewer :viewer!viewer@viewer.tmi.twitch.tv PRIVMSG #testchannel :!queue\r\n',
  )
  internals.handleData(
    '@display-name=Viewer;login=viewer :viewer!viewer@viewer.tmi.twitch.tv PRIVMSG #testchannel :einfach so\r\n',
  )
  internals.handleData(
    '@display-name=Viewer;login=viewer :viewer!viewer@viewer.tmi.twitch.tv PRIVMSG #testchannel :!arena\r\n',
  )
  internals.handleData(
    '@display-name=Viewer;login=viewer :viewer!viewer@viewer.tmi.twitch.tv PRIVMSG #testchannel :!lobby\r\n',
  )
  internals.handleData(
    '@display-name=Viewer;login=viewer :viewer!viewer@viewer.tmi.twitch.tv PRIVMSG #testchannel :!help\r\n',
  )
  internals.handleData(
    '@display-name=Viewer;login=viewer :viewer!viewer@viewer.tmi.twitch.tv PRIVMSG #testchannel :!sr\r\n',
  )
  await new Promise((resolve) => setTimeout(resolve, 20))

  assert.ok(replies.some((reply) => reply.includes('queued https://youtu.be/abc for Viewer')))
  assert.ok(replies.some((reply) => reply.includes('Aktuell: Song A (von Alice)')))
  assert.ok(replies.some((reply) => reply.includes('Arena live: https://example.test/live')))
  assert.ok(replies.some((reply) => reply.includes('Lobby: https://example.test/lobby')))
  assert.ok(replies.some((reply) => reply.includes('Befehle: !sr <YouTube-Link>')))
  assert.ok(replies.some((reply) => reply.includes('Nutzung: !sr <YouTube-Link>')))
  assert.ok(incoming.some((message) => message.name === 'Viewer' && message.text === 'einfach so'))
  assert.equal(bot.getStatus().commandsHandled, 6)
  assert.equal(bot.getStatus().messagesSent, 0)
})

test('TwitchStreamer reports missing configuration and unavailable tooling', () => {
  const previousPath = process.env.PATH
  const previousAutoStream = process.env.AUTO_STREAM
  process.env.PATH = ''
  delete process.env.AUTO_STREAM
  try {
    const unconfigured = new TwitchStreamer({
      pageUrl: 'http://127.0.0.1:8787/live',
    })
    assert.equal(unconfigured.configured, false)
    assert.equal(unconfigured.getStatus().state, 'not_configured')
    assert.equal(unconfigured.getStatus().live, false)

    const unavailable = new TwitchStreamer({
      streamKey: 'secret-key',
      pageUrl: 'http://127.0.0.1:8787/live',
    })
    assert.equal(unavailable.configured, true)
    assert.equal(unavailable.available, false)
    const status = unavailable.getStatus()
    assert.equal(status.state, 'unavailable')
    assert.deepEqual(status.missing, ['ffmpeg', 'Xvfb', 'Chromium'])
    assert.equal(status.autostart, false)
    process.env.AUTO_STREAM = 'true'
    assert.equal(unavailable.getStatus().autostart, true)
    assert.equal(unavailable.start().state, 'unavailable')
  } finally {
    process.env.PATH = previousPath
    if (previousAutoStream === undefined) delete process.env.AUTO_STREAM
    else process.env.AUTO_STREAM = previousAutoStream
  }
})

test('TwitchStreamer launches supervised pipeline, redacts key and stops cleanly', async () => {
  const tempDir = mkdtempSync(path.join(os.tmpdir(), 'twitch-streamer-test-'))
  const x11Dir = path.join(tempDir, 'x11')
  const argsFile = path.join(tempDir, 'ffmpeg-args.txt')
  mkdirSync(x11Dir, { recursive: true })

  const makeExecutable = (name: string, content: string) => {
    const file = path.join(tempDir, name)
    writeFileSync(file, content, 'utf8')
    chmodSync(file, 0o755)
    return file
  }
  const xvfb = makeExecutable(
    'fake-xvfb',
    `#!/bin/sh\nfor last; do :; done\nmkdir -p "${x11Dir}"\ntouch "${x11Dir}/X\${last#:}"\ntrap 'exit 0' TERM INT\nwhile true; do sleep 1; done\n`,
  )
  const chromium = makeExecutable(
    'fake-chromium',
    "#!/bin/sh\ntrap 'exit 0' TERM INT\nwhile true; do sleep 1; done\n",
  )
  const ffmpeg = makeExecutable(
    'fake-ffmpeg',
    `#!/bin/sh\nprintf '%s\\n' "$@" > "${argsFile}"\ntrap 'exit 0' TERM INT\nwhile true; do sleep 1; done\n`,
  )

  const secretKey = 'live-secret-key-should-not-leak'
  const streamer = new TwitchStreamer({
    streamKey: secretKey,
    pageUrl: 'http://127.0.0.1:8787/live?stream=1',
    display: ':199',
    x11SocketDir: x11Dir,
    ffmpegBin: ffmpeg,
    xvfbBin: xvfb,
    chromiumBin: chromium,
    audioUrl: 'tcp://127.0.0.1:43210',
    warmupMs: 350,
  })

  try {
    assert.equal(streamer.getStatus().configured, true)
    assert.equal(streamer.getStatus().available, true)
    streamer.start()
    const deadline = Date.now() + 5000
    while (streamer.getStatus().state !== 'live' && Date.now() < deadline) {
      await new Promise((resolve) => setTimeout(resolve, 80))
    }
    const liveStatus = streamer.getStatus()
    assert.equal(liveStatus.state, 'live', liveStatus.lastError)
    assert.equal(liveStatus.live, true)
    assert.ok(!JSON.stringify(liveStatus).includes(secretKey))

    let args = ''
    const argsDeadline = Date.now() + 2000
    while (!args && Date.now() < argsDeadline) {
      try {
        args = readFileSync(argsFile, 'utf8')
      } catch {
        await new Promise((resolve) => setTimeout(resolve, 40))
      }
    }
    assert.ok(args.includes('x11grab'))
    assert.ok(args.includes('libx264'))
    assert.ok(args.includes('s16le'))
    assert.ok(args.includes('tcp://127.0.0.1:43210'))
    assert.ok(!args.includes('anullsrc'))
    assert.ok(args.includes(`rtmp://live.twitch.tv/app/${secretKey}`))
  } finally {
    await streamer.stop()
    rmSync(tempDir, { recursive: true, force: true })
  }

  const finalStatus = streamer.getStatus()
  assert.equal(finalStatus.state, 'stopped')
  assert.equal(finalStatus.live, false)
})

test('TwitchStreamer restarts the pipeline automatically after an FFmpeg crash', async () => {
  const tempDir = mkdtempSync(path.join(os.tmpdir(), 'twitch-streamer-restart-'))
  const x11Dir = path.join(tempDir, 'x11')
  const counterFile = path.join(tempDir, 'ffmpeg-runs.txt')
  mkdirSync(x11Dir, { recursive: true })

  const makeExecutable = (name: string, content: string) => {
    const file = path.join(tempDir, name)
    writeFileSync(file, content, 'utf8')
    chmodSync(file, 0o755)
    return file
  }
  const xvfb = makeExecutable(
    'fake-xvfb',
    `#!/bin/sh\nfor last; do :; done\nmkdir -p "${x11Dir}"\ntouch "${x11Dir}/X\${last#:}"\ntrap 'exit 0' TERM INT\nwhile true; do sleep 1; done\n`,
  )
  const chromium = makeExecutable(
    'fake-chromium',
    "#!/bin/sh\ntrap 'exit 0' TERM INT\nwhile true; do sleep 1; done\n",
  )
  const ffmpeg = makeExecutable(
    'fake-ffmpeg',
    `#!/bin/sh\nn=$(cat "${counterFile}" 2>/dev/null || echo 0)\nn=$((n + 1))\necho "$n" > "${counterFile}"\ntrap 'exit 0' TERM INT\nif [ "$n" -eq 1 ]; then sleep 0.3; exit 1; fi\nwhile true; do sleep 1; done\n`,
  )

  const streamer = new TwitchStreamer({
    streamKey: 'restart-test-key',
    pageUrl: 'http://127.0.0.1:8787/live?stream=1',
    display: ':198',
    x11SocketDir: x11Dir,
    ffmpegBin: ffmpeg,
    xvfbBin: xvfb,
    chromiumBin: chromium,
    warmupMs: 300,
  })

  const readRuns = () => {
    try {
      return Number(readFileSync(counterFile, 'utf8').trim()) || 0
    } catch {
      return 0
    }
  }

  try {
    streamer.start()
    const deadline = Date.now() + 7000
    while (
      (streamer.getStatus().state !== 'live' ||
        streamer.getStatus().restarts < 1 ||
        readRuns() < 2) &&
      Date.now() < deadline
    ) {
      await new Promise((resolve) => setTimeout(resolve, 100))
    }
    const status = streamer.getStatus()
    assert.equal(status.state, 'live', status.lastError)
    assert.ok(status.restarts >= 1)
    assert.equal(status.live, true)
  } finally {
    await streamer.stop()
    rmSync(tempDir, { recursive: true, force: true })
  }
})
