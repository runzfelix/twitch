# Twitch Studio

Twitch Studio is a browser-based streaming control surface prototype built with React, TypeScript, Vite, Express, and Socket.IO. It includes a draggable/rotatable OBS-style scene canvas, source management, audio mixer UI, screen and camera controls, scene persistence, arena lobby concepts, game catalog, music queue UI, and an animated visualizer.

## Included now

- OBS-style workspace: scene list, source list, preview canvas, properties panel
- Drag, resize, rotate, add, rename, and remove canvas sources
- Scene persistence through browser local storage
- Arena, Lobby, and Music/Visualizer example scenes
- Camera, microphone, and screen-share browser actions
- Live control state and reconnect configuration UI
- Real-time Socket.IO lobby, chat, match, and music-queue backend
- Health and state API endpoints
- Render and Docker deployment files

## Important production boundary

A browser cannot safely store a Twitch stream key or publish RTMP video without a compliant backend/media pipeline. Twitch OAuth and stream credentials must remain server-side. RTMP production normally uses FFmpeg, OBS-compatible ingest, or an approved cloud media relay. Also obtain all required rights and Twitch API permissions before streaming music or using public chat automation.

## Run locally

Requirements: Node.js 22+

```powershell
npm.cmd install
npm.cmd run dev:full
```

Open:

- Studio: http://localhost:5173
- API: http://localhost:8787/api/health

## Build

```powershell
npm.cmd run build
npm.cmd run preview
```

## Environment

Copy `.env.example` to `.env` and fill only server-side secrets. Never prefix Twitch secrets or database auth tokens with `VITE_`.

## Persistence

The initial release persists scene layout locally in `localStorage`. The Express backend has in-memory lobby, match, and music state suitable for development and demos. For production, connect Turso or another database in `server.ts`, use migrations, and persist players, Elo/rating history, matches, replays, scenes, music queue, and audit events.

## Render deployment

1. Push the project to GitHub.
2. Create a Render Web Service.
3. Select Docker or Node runtime.
4. Set environment variables from `.env.example`.
5. Deploy the repository.
6. Confirm `/api/health` responds successfully.

## Roadmap

- Turso/Drizzle migrations and authentication
- Twitch OAuth, EventSub, chat commands, moderation, and stream ingestion
- FFmpeg or WebRTC media pipeline with automatic reconnect
- Canvas source resize handles and keyboard nudging
- Touch-optimized layout for iPad
- Matchmaking, inactivity timers, Elo, replays, and 50 game catalog entries
- YouTube playback and rights-compliant audio queue management
- Multiple configurable visualizer engines
- OBS-style groups, masks, transitions, audio filters, scenes, and NDI/WebRTC sources

## Implemented

- OBS-style Studio with scenes, sources, drag/resize/rotate controls, mixer UI, and persisted scene layout
- Public Arena lobby at `/lobby`
- 50-game arena catalog API
- Real-time players, matches, lobby, chat, and music queue through Socket.IO
- Elo calculation and match result API
- Inactivity status handling
- Turso persistence when `TURSO_DATABASE_URL` is configured
- Twitch OAuth token exchange and stream status endpoint
- YouTube-only server-side music request validation
- Render, Docker, and health-check configuration

## Run

```powershell
npm.cmd run dev
npm.cmd run dev:server
```

Studio: `http://localhost:5173`  
Lobby: `http://localhost:5173/lobby`  
API: `http://localhost:8787/api/health`

## Production build

```powershell
npm.cmd run build
npm.cmd start
```

Set `NODE_ENV=production` to serve `dist` from Express.

## Twitch OAuth

OAuth must use Twitch HTTPS redirect URLs. Tokens and stream keys remain server-side. Configure `TWITCH_CLIENT_ID`, `TWITCH_CLIENT_SECRET`, `TWITCH_CHANNEL`, and `TWITCH_STREAM_KEY`.

## Turso

Configure `TURSO_DATABASE_URL` and `TURSO_AUTH_TOKEN`. The backend automatically creates player, match, scene, and music tables.

## Important limitations

Actual video publishing requires a server-side RTMP/WebRTC/FFmpeg media pipeline and cannot be implemented securely in a browser alone. The 50 catalog entries require individual game mechanics and legal assets; this build provides a scalable catalog, lobby, match state, replay storage fields, and result/Elo API. YouTube playback also requires compliance with rights, embedding, and platform API rules.
