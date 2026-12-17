# Twitch Studio

Browser-basiertes Streaming-Studio und Arena-Lobby im OBS-Stil mit 50 vollständig spielbaren Minigames, gebaut mit React 19, TypeScript, Vite, Express 5, Socket.IO, Zod und optional Turso/libSQL.

## Enthaltene Features

### Studio (`/`)
- OBS-artiger Workspace mit Szenenliste, Quellenliste, 16:9-Bühne und Eigenschaften-Panel
- Szenen-CRUD, Umbenennen, Sortieren, Duplizieren und Löschen (lokal und in der Cloud)
- Undo/Redo für Szenen- und Quelländerungen (Strg+Z / Strg+Shift+Z bzw. Strg+Y)
- Aktive Szene per Knopfdruck live in den Stream senden; Änderungen an der Live-Szene werden automatisch nachgezogen
- Eingebettete Stream-Vorschau (`/live?preview=1`) direkt im Studio
- Standard-Szene „Live Arena (OBS)“ als 1280×720-Browserquelle auf `/live`; weitere Szenen für Kamera, Chat, Musik und Lobby
- Quellen: Kamera, Mikrofon, Bildschirm, Chat, Timer, Musik-Visualizer, Text, Video, Bild und Browser
- Bildschirm- und Kameraquellen sind prozentual zuschneidbar (`cropX`, `cropY`, `cropW`, `cropH`); mehrere Bildschirm-Quellen können verschiedene Ausschnitte gleichzeitig im Stream verteilen
- Automatische iPad-Drehungskorrektur für Bildschirmquellen: iPad-Safari liefert den geteilten Bildschirm oft 90° nach rechts gedreht, deshalb wird auf dem iPad standardmäßig 90° links ausgeglichen (pro Quelle auch manuell einstellbar)
- Bildschirm-/Kamera-Frames werden aus dem Studio per Socket.IO an den Server gesendet und im Live-Kompositor dargestellt
- Drag & Drop, Resize und Rotation per Maus oder Touch, Pfeiltasten-Nudging und Entf-Shortcut
- Ebenen-Management (Vordergrund/Hintergrund), Sperren, Sichtbarkeit, Deckkraft und Rotation
- Szenen werden lokal im `localStorage` gespeichert und können über die API in Turso/Server gespeichert und geladen werden
- Medien-Mixer: Kamera, Bildschirmfreigabe und Mikrofon mit Geräteauswahl, Fehlerbehandlung und RMS-Pegelanzeige
- Musik-Queue mit YouTube-URL-Prüfung, serverseitiger Audiowiedergabe im Stream und Visualizer-Presets (Balken, Kreis, Welle); Audio-Status, Tool-Prüfung und Testton-Button im Studio
- Twitch-Status, Chat-Bot-Diagnose (`lastError`, Verbindung, Befehlszähler) und OAuth-Login/Callback-Flow (Konfiguration über Server-Umgebungsvariablen)

### Lobby (`/lobby`)
- Spieler-Join mit lokal gespeicherter Identität, Auto-Rejoin, Heartbeats und Inaktivitätsstatus
- Rangliste mit Elo, Siegen/Niederlagen und Profil-Modal mit Match-Historie
- Herausforderungs-Workflow (senden, annehmen, ablehnen) und automatische Match-Erstellung inklusive initialem Spielstand
- Live-Chat über Socket.IO
- Gemeinsame Musik-Queue mit Visualizer
- Katalog mit 50 Spielen, Kategorien, Suche und Auswahl für Herausforderungen
- Direkte „Spielen“-Buttons für lokale Bot-Partien und aktive Online-Matches

### Spielen (`/play`)
- 50 echte, spielbare Spiele mit gemeinsamer Engine-Architektur unter `src/engine/` (Grid-, Choice-, Input-, Memory-, Reflex-, Strategie- und Brettspiel-Engines)
- Lokales Solo-Duell gegen den Bot mit drei Schwierigkeitsstufen, Neustart, Ergebnisanzeige und lokaler Historie
- Online-Matches unter `/play/:matchId` mit serverseitiger Zugvalidierung, Live-Updates per Socket.IO und Spielerperspektive
- Server berechnet Ergebnis und Elo, speichert `gameState` sowie alle Aktionen im Replay (`replay_json`) und persistiert Züge in `match_turns`
- Unterstützte Spiele: Tic Tac Toe, Vier Gewinnt, Schach Blitz, Dame, Reversi, Backgammon-Race, Mühle, Go 9x9, Checkers, Connect Five, Asteroids, Pong Duel, Snake, Breakout, Space Invaders, Flappy Dash, Brick Blaster, Racer 2D, Tank Arena, Laser Maze, Memory Match, Simon Says, Card Recall, Number Grid, Pattern Path, Emoji Pairs, Sequence Echo, Tile Flip, Word Memory, Color Count, Reaction Tap, Whack A Mole, Quick Draw, Target Rush, Color Reflex, Go No Go, Aim Trainer, Typing Sprint, Balance Beam, Catch The Light, Tower Defense, Schach Taktik, Colony Build, Island Control, Mine Sweeper, Sudoku Duell, Chess Puzzle, Resource Race, Dungeon Tactics und Fleet Command
- Keine Chart-Libraries: Visualisierungen und Spielbretter nutzen SVG/CSS

### Immer-live-Bühne (`/live`, auch `/arena`)
- Server-autonomer Szenen-Kompositor: Ist eine Studio-Szene live geschaltet, rendert `/live` deren Quellen (Bildschirm-/Kamera-Frames, Visualizer, Chat-Overlay, Text, Timer, Bilder, Videos und Browserquellen); ohne aktive Szene läuft die autonome Arena-Show
- Live-Schaltung und Bearbeitung der aktiven Szene laufen in Echtzeit über Socket.IO (`scene:live`, `studio:screen-frame`, `screen:frame`, `screen:frames`)
- Server-autonome Arena: Bot-gegen-Bot-Matches laufen dauerhaft auf dem Server weiter, auch wenn kein Browser, Tab oder Socket verbunden ist
- Automatischer Rundlauf durch alle 50 Spiele mit eigenem Erscheinungsbild pro Spiel: 50 eindeutige Farbpaletten, Szenennamen und animierte Hintergrundmuster (Grid, Ringe, Balken, Wellen, Sterne, Orbit, Diamanten, Dreiecke, Regen, Tunnel)
- Großer Live-Visualizer als Fullscreen-Canvas, Spielbrett in Echtzeit, Arena-Legende, letzte Matches und Vorschau der nächsten Spiele
- Reconnect-fähige Socket.IO-Verbindung inklusive HTTP-Fallback, damit die Szene nach Verbindungsabbrüchen automatisch weiterläuft
- Direkt als OBS-Browserquelle nutzbar: `https://<dein-service>.onrender.com/live` (1280×720 oder 1920×1080, Browserquelle auf 100 %)
- Song-Audio wird serverseitig über `yt-dlp` + FFmpeg als PCM bereitgestellt und in die RTMP-Pipeline eingespeist; nach dem Songende rückt die Queue automatisch weiter

### Backend
- REST-API mit Zod-Validierung für alle Eingaben
- Socket.IO-Echtzeitereignisse für Spieler, Matches (`match:update`, `match:finished`), Herausforderungen, Musik, Szenen, Chat und Arena (`arena:update`)
- Rate-Limiting, Security-Header, CORS, begrenzte Body-Größe, JSON-404/Error-Handler und Graceful Shutdown
- Speicherbegrenzung für Dauerbetrieb: alte abgeschlossene Matches, Musikwünsche und Herausforderungen werden automatisch aufgeräumt (konfigurierbar über `MAX_*`-Variablen)
- Turso-Persistenz, sobald `TURSO_DATABASE_URL` gesetzt ist, inklusive Schema-Erstellung und Laden des Zustands beim Start; sonst In-Memory-Betrieb
- Health-Endpunkt `/api/health` inklusive Arena-, Stream- und Audio-Status; separater Arena-Snapshot unter `/api/arena`
- Twitch-Chat-Bot über TLS-IRC: verbindet sich automatisch neu, sendet Rundenankündigungen mit Arena- und Lobby-Link und beantwortet `!sr <YouTube-Link>`, `!queue`, `!arena`, `!lobby` und `!help`; eingehende Chatnachrichten werden für Chat-Overlays an die App weitergeleitet, Fehler und Verbindungsstatus sind im Studio sichtbar
- Server-seitiger Twitch-RTMP-Streamer: startet Xvfb + Chromium-Kiosk auf `/live` + FFmpeg und published dauerhaft an Twitch, inklusive Supervisor mit Auto-Restart und Status-Endpunkten
- Serverseitige Audio-Bridge: `yt-dlp` löst YouTube-Wünsche auf, FFmpeg dekodiert zu PCM auf einem lokalen TCP-Audiostream, der als Tonquelle der RTMP-Pipeline dient (Stille-Fallback, Fehlerdiagnose, Auto-Advance)

## Voraussetzungen

- Node.js 22+
- npm
- Git (für den Push zu GitHub)
- Für Server-Streaming: `ffmpeg`, `xvfb`/`Xvfb`, `chromium` und `yt-dlp` im `PATH` (im Docker-Image bereits enthalten)

## Lokal starten

```bash
npm ci
cp .env.example .env
npm run dev:full
```

- Studio: http://localhost:5173
- Lobby: http://localhost:5173/lobby
- Spielen: http://localhost:5173/play
- Immer-live-Bühne: http://localhost:5173/live
- API: http://localhost:8787/api/health

Im Dev-Modus proxied Vite `/api` und `/socket.io` an das Backend. `.env` wird vom Server automatisch gelesen (nur Server-Secrets, niemals mit `VITE_` prefixen).

### Hinweis für Termux/Android

Auf Android unterstützen einige native npm-Pakete (`libsql`, `@rolldown/binding-android-arm64`) die Plattform nicht direkt. Lokal unter Termux funktioniert die Installation so:

```bash
npm install --force
npm install --no-save --force @rolldown/binding-wasm32-wasi@1.4.0
```

TypeScript ist aus demselben Grund auf `~5.9.3` gepinnt (die JS-Implementierung läuft plattformunabhängig). Auf Linux/macOS/Render funktioniert `npm ci` ohne diesen Workaround.

## Scripts

```bash
npm run dev:full   # Vite + Express parallel
npm run build      # Typecheck + Production-Build nach dist/
npm start          # Express-Server (Production serviert dist/, wenn NODE_ENV=production)
npm test           # Unit-, Engine- und API/Socket-Integrationstests inkl. 12h-Simulation
npm run soak       # Echtzeit-Soak-Test (Standard 60s), z. B. 12h: SOAK_MS=43200000 npm run soak
npm run lint       # oxlint (0 Warnings)
npm run typecheck  # tsc -b
```

## Umgebungsvariablen

Siehe `.env.example`:

- `PORT` (Standard `8787`; Render setzt `PORT` automatisch)
- `NODE_ENV` (in Produktion `production`, damit Express `dist/` und SPA-Routen ausliefert)
- `VITE_STUDIO_SERVER` (optional, leer lassen für Dev-Proxy bzw. Same-Origin-Produktion; wird beim Build eingebettet)
- `CORS_ORIGIN` (optional, Standard: alle Origins)
- `LOBBY_URL` (optional; Link in der UI, z. B. `https://<dein-service>.onrender.com/lobby`; eine reine Basis-URL wird automatisch um `/lobby` ergänzt)
- `RATE_LIMIT_MAX` (Standard `600` Requests/Minute/IP)
- `PLAYER_INACTIVITY_MS` (Standard `300000`)
- `ARENA_ENABLED` (Standard `true`; server-autonome Arena ein/aus)
- `ARENA_STEP_MS` (Standard `1100` ms pro Bot-Aktion; für Tests heruntersetzbar, Minimum 25 ms)
- `MAX_FINISHED_MATCHES`, `MAX_MUSIC_QUEUE`, `MAX_CHALLENGES` (Standard `250`, `200`, `300`; Speicherobergrenzen für Dauerbetrieb)
- `PUBLIC_URL` (optional; öffentliche Basis-URL für Chat-Links/Stream-Seite, sonst `RENDER_EXTERNAL_URL` bzw. `LOBBY_URL`-Origin)
- `ADMIN_TOKEN` (optional; schützt `POST /api/stream/start` und `POST /api/stream/stop` per `x-admin-token`-Header oder `Authorization: Bearer …`; ohne Token sind die Endpunkte offen)
- `TWITCH_CLIENT_ID`, `TWITCH_CLIENT_SECRET`, `TWITCH_CHANNEL`, `TWITCH_STREAM_KEY`
- `TWITCH_RTMP_URL` (Standard `rtmp://live.twitch.tv/app`)
- `TWITCH_BOT_USERNAME`, `TWITCH_BOT_OAUTH_TOKEN` (Chat-Bot; Token auch als `TWITCH_BOT_TOKEN` oder `TWITCH_ACCESS_TOKEN`, Präfix `oauth:` optional)
- `AUTO_STREAM` (Standard `false`; nur mit `true` startet der RTMP-Stream beim Boot automatisch, sobald `TWITCH_STREAM_KEY` und die Werkzeuge vorhanden sind), `STREAM_PAGE_URL`, `STREAM_WIDTH` (`1280`), `STREAM_HEIGHT` (`720`), `STREAM_FPS` (`30`), `STREAM_BITRATE` (`3500k`), `STREAM_PRESET` (`veryfast`), `STREAM_DISPLAY` (`:99`)
- `FFMPEG_BIN`, `YTDLP_BIN`, `XVFB_BIN`, `CHROMIUM_BIN` (optional; überschreiben die automatische Tool-Suche im `PATH`; das Docker-Image installiert `ffmpeg`, `yt-dlp`, `chromium` und `xvfb`)
- `TURSO_DATABASE_URL`, `TURSO_AUTH_TOKEN`

Twitch- und Datenbank-Secrets niemals mit `VITE_` prefixen.

## API-Überblick

| Methode | Pfad | Zweck |
| --- | --- | --- |
| GET | `/api/health` | Health-Check inkl. Arena-Status/Uptime |
| GET | `/api/state` | Kompletter Lobby-/Studio-Zustand inkl. Matches, Spielständen und Arena-Snapshot |
| GET | `/api/arena` | Aktueller Snapshot der immer-laufenden Arena-Show |
| GET | `/api/games`, `/api/games/:id` | 50-Spiele-Katalog |
| POST | `/api/players`, GET `/api/players/:id` | Spieler beitreten, Profil + Historie |
| POST | `/api/challenges`, `/api/challenges/:id/respond` | Herausforderung senden/beantworten |
| POST | `/api/matches` | Match anlegen (initialisiert Spielstand, falls Engine vorhanden) |
| POST | `/api/matches/:id/action` | Zug abgeben; serverseitige Validierung, Zug-Historie, Elo bei Spielende |
| POST | `/api/matches/:id/result` | Manuelles Ergebnis melden (Fallback) + Elo |
| GET/POST/DELETE | `/api/music`, `/api/music/:id`, `/api/music/:id/play` | Musik-Queue |
| GET/POST/DELETE | `/api/scenes`, `/api/scenes/:id` | Szenen-Persistenz |
| GET/POST | `/api/live/scene` | Aktive Live-Szene lesen/setzen (leer = Arena-Show) |
| GET | `/api/audio/status` | Status der serverseitigen Song-Audio-Bridge (inkl. Clients, yt-dlp/FFmpeg-Verfügbarkeit) |
| POST | `/api/audio/test` | Kurzen Testton in den laufenden Stream senden (Diagnose) |
| GET | `/api/twitch/status`, `/api/twitch/login` | Twitch-Status/OAuth-Start (inkl. Chat- und Stream-Status) |
| POST | `/api/twitch/callback` | Twitch-Authorization-Code-Austausch |
| GET | `/api/chat/status` | Status des Twitch-Chat-Bots (verbunden, gesendete Nachrichten, Befehle, Fehler) |
| GET | `/api/stream/status` | Status des RTMP-Streamers (live, Auflösung, Restarts, Fehler) |
| POST | `/api/stream/start`, `/api/stream/stop` | Server-Stream starten/stoppen (optional `ADMIN_TOKEN`) |

## Persistenz

Szenen liegen im Browser in `localStorage` (automatisch) und können über „Cloud speichern“/„Cloud laden“ zusätzlich über die API gespeichert werden. Ohne `TURSO_DATABASE_URL` hält der Server Spieler, Matches, Musik, Herausforderungen und Szenen im Speicher. Mit Turso werden Tabellen automatisch angelegt und der Zustand beim Start wiederhergestellt. Matches speichern ihren Spielstand und Aktionsverlauf in `replay_json`; einzelne Züge werden in `match_turns` protokolliert.

## Deployment auf Render – Schritt für Schritt

Diese Anleitung ist für ein frisches GitHub-Repository bzw. den ersten Render-Deploy gedacht. Du brauchst nur einen GitHub- und einen Render-Account.

### 1. Änderungen zu GitHub pushen

Im Projektordner (Branch `ki-bearbeitung`):

```bash
git status
git add .
git commit -m "Twitch Studio mit 50 spielbaren Spielen und Online-Play"
git push -u origin ki-bearbeitung
```

`.env` ist in `.gitignore` und wird nicht mitgepusht – Secrets gehören ausschließlich in die Render-Umgebungsvariablen.

Öffne danach `https://github.com/runzfelix/twitch` und prüfe, ob der Branch `ki-bearbeitung` sichtbar ist.

> **Wichtig für Render Blueprint:** `render.yaml` wird von Render aus dem Standard-Branch (meist `main`) gelesen. Wenn du den Blueprint-Weg nutzt, merge den Branch vorher in `main` (oder stelle im Render-Service nachträglich den Branch um):
>
> ```bash
> git checkout main
> git merge ki-bearbeitung
> git push origin main
> ```
>
> Alternativ nutzt du den manuellen Web-Service-Weg unten und wählst dort direkt `ki-bearbeitung` als Branch.

### 2. Variante A: Schnellster Weg über Blueprint (`render.yaml`)

1. Melde dich bei [render.com](https://render.com) an.
2. Klicke oben rechts auf **New +** → **Blueprint**.
3. Verbinde GitHub, falls noch nicht geschehen, und wähle das Repository `runzfelix/twitch` aus.
4. Render liest `render.yaml` und legt den **Docker**-Service `twitch-studio` an. Klicke auf **Apply**.
5. Wähle den Instance-Typ **Standard** (2 GB RAM / 1 CPU). **Starter mit 512 MB ist für Chromium + Xvfb + FFmpeg + Node zu knapp** und kann beim Streamen abstürzen.
6. Beim Anlegen fragt Render nach den Secrets (`TWITCH_STREAM_KEY`, `TWITCH_CHANNEL`, `TWITCH_BOT_USERNAME`, `TWITCH_BOT_OAUTH_TOKEN`, optional `ADMIN_TOKEN`). Diese können auch später im Dashboard unter **Environment** eingetragen werden.
7. Render baut das mitgelieferte `Dockerfile` (Node-Build + Laufzeit mit `ffmpeg`, `yt-dlp`, `chromium`, `xvfb` und Fonts) und startet den Server mit `npm start`. Warte, bis der Status **Live** ist (erster Build ca. 3–8 Minuten wegen der Alpine-Pakete).
8. Öffne `https://<service-name>.onrender.com`. Prüfe:
   - `/api/health` liefert `ok: true` sowie den Stream-/Chat-Status.
   - `/api/stream/status` zeigt bei gesetztem `TWITCH_STREAM_KEY` `live: true` und `state: "live"` (bei fehlenden Tools `state: "unavailable"`).
   - `/play`, `/lobby` und `/live` sind erreichbar.

### 2. Variante B: Manueller Web Service (Docker, ohne `render.yaml`)

1. Render-Dashboard → **New +** → **Web Service**.
2. Repository `runzfelix/twitch` verbinden. Branch `ki-bearbeitung` (oder `main` nach Merge) auswählen.
3. Einstellungen setzen:
   - **Name:** `twitch-studio` (oder frei wählbar)
   - **Root Directory:** leer lassen
   - **Runtime:** **Docker**
   - **Dockerfile Path:** `./Dockerfile`
   - **Health Check Path:** `/api/health`
4. Unter **Environment Variables** diese Werte anlegen:

   | Key | Value | Pflicht? |
   | --- | --- | --- |
   | `NODE_ENV` | `production` | Ja (das Dockerfile setzt es bereits) |
   | `TWITCH_STREAM_KEY` | Stream-Key aus dem Twitch-Dashboard | Ja für den RTMP-Stream |
   | `TWITCH_CHANNEL` | Twitch-Kanalname (ohne `#`) | Ja für den Chat-Bot |
   | `TWITCH_BOT_USERNAME` | Twitch-Login des Chat-Bots (oder Kanalname) | Ja für den Chat-Bot |
   | `TWITCH_BOT_OAUTH_TOKEN` | OAuth-Token mit `chat:read` und `chat:edit` | Ja für den Chat-Bot |
   | `ADMIN_TOKEN` | beliebiges langes Geheimnis | Empfohlen – schützt Start/Stop-API und Studio-Buttons |
   | `AUTO_STREAM` | `false` (Standard) | Nein – nur mit `true` startet der Stream beim Boot automatisch; sonst im Studio starten |
   | `PUBLIC_URL` | `https://<service-name>.onrender.com` | Nein – auf Render wird `RENDER_EXTERNAL_URL` automatisch verwendet |
   | `TWITCH_CLIENT_ID` / `TWITCH_CLIENT_SECRET` | Twitch-App-Credentials | Optional für OAuth-Login im Studio |
   | `TWITCH_RTMP_URL` | `rtmp://live.twitch.tv/app` | Optional – z. B. näherer Twitch-Ingest |
   | `STREAM_WIDTH` / `STREAM_HEIGHT` / `STREAM_FPS` / `STREAM_BITRATE` / `STREAM_PRESET` | `1280` / `720` / `30` / `3500k` / `veryfast` | Optional |
   | `LOBBY_URL` | `https://<service-name>.onrender.com/lobby` | Optional |
   | `TURSO_DATABASE_URL` / `TURSO_AUTH_TOKEN` | Turso-Datenbank | Optional für Persistenz |
   | `VITE_STUDIO_SERVER` | leer lassen | Nein – Same-Origin nutzen |

   `PORT` **nicht** manuell setzen – Render injiziert den Port automatisch. `TWITCH_BOT_TOKEN` bzw. `TWITCH_ACCESS_TOKEN` werden als Alternativen zu `TWITCH_BOT_OAUTH_TOKEN` akzeptiert.

5. Instance Type **Standard** (2 GB RAM) wählen und auf **Create Web Service** klicken.
6. Logs beobachten, bis `Your service is live` erscheint. Danach `/api/health`, `/api/stream/status`, `/live` und `/play` testen.

### 2.1 Twitch-Stream und Chat-Bot einrichten

1. **Stream-Key:** Im [Twitch Dashboard → Settings → Stream](https://dashboard.twitch.tv/settings/stream) den Primary Stream Key kopieren und in Render als `TWITCH_STREAM_KEY` eintragen. Kein `rtmp://` davor, kein `oauth:` – nur der Key.
2. **Chat-Bot:** Entweder `TWITCH_BOT_USERNAME` + `TWITCH_BOT_OAUTH_TOKEN` (Token mit `chat:read chat:edit`) setzen, oder `TWITCH_CLIENT_ID`/`TWITCH_CLIENT_SECRET` konfigurieren und im Studio auf **Mit Twitch verbinden** klicken (der Token gilt dann bis zum nächsten Server-Neustart). Fehlt `TWITCH_CHANNEL` oder `TWITCH_BOT_USERNAME`, versucht der Server den Twitch-Login des Tokens über die Helix-API zu ermitteln. Verbindungsfehler, fehlende Scopes und der Token-Status werden im Studio unter **Twitch → Chat-Bot** angezeigt. Für dauerhaften Betrieb ist ein eigener Bot-Token als Umgebungsvariable empfohlen.
3. **Song-Audio im Stream:** Der Server nutzt `yt-dlp` und FFmpeg, um den aktuell spielenden Song als PCM in die RTMP-Pipeline einzuspeisen. Das Docker-Image bringt beide Werkzeuge mit; lokal müssen `ffmpeg` und `yt-dlp` im `PATH` liegen. Im Studio unter **Twitch → Stream-Audio** siehst du, wie viele Stream-Audio-Clients verbunden sind, ob `yt-dlp`/FFmpeg verfügbar sind und welche Fehlermeldung es gibt. Mit **Testton senden** kannst du den Tonweg unabhängig von YouTube prüfen.
4. **Arena-/Lobby-Links im Chat:** `PUBLIC_URL` setzen, falls die App nicht auf Render läuft; auf Render wird automatisch `RENDER_EXTERNAL_URL` genutzt (auch `/live` oder `/lobby` am Ende werden automatisch als Basis-URL normalisiert). Der Bot postet pro neuer Arena-Runde die Links `PUBLIC_URL/live` (zuschauen) und `PUBLIC_URL/lobby` (mitspielen) und antwortet auf `!sr <YouTube-Link>`, `!queue`, `!arena`, `!lobby` und `!help`.
5. **Stream starten/stoppen:** Standardmäßig startet der Stream **nicht** von allein. Im Studio unter **Twitch → Live-Stream** auf Start klicken oder `POST /api/stream/start` aufrufen. Der Supervisor hält die Pipeline dann bis zum Stopp am Laufen und startet sie nach Abstürzen mit Backoff neu. Nur mit `AUTO_STREAM=true` startet der Server die Pipeline zusätzlich beim Boot automatisch. Stoppen:
   ```bash
   curl -X POST -H "x-admin-token: $ADMIN_TOKEN" https://<service-name>.onrender.com/api/stream/stop
   curl -X POST -H "x-admin-token: $ADMIN_TOKEN" https://<service-name>.onrender.com/api/stream/start
   ```
   Nach `stop` bleibt der Stream aus (kein Auto-Restart), bis `start` erneut aufgerufen wird. Bei `AUTO_STREAM=true` startet er nach einem Container-Neustart wieder automatisch; mit Standard `AUTO_STREAM=false` bleibt er bis zum manuellen Start aus.

### 3. Optional: Turso-Datenbank für dauerhafte Daten

Ohne Datenbank läuft alles In-Memory: Nach einem Neustart sind Spieler, Matches, Musik-Queue und Szenen weg. Für dauerhafte Speicherung:

1. Auf [turso.tech](https://turso.tech) anmelden, Datenbank anlegen und URL + Auth-Token kopieren.
2. In Render unter **Environment** `TURSO_DATABASE_URL` und `TURSO_AUTH_TOKEN` setzen.
3. Neu deployen. Der Server legt die Tabellen beim Start automatisch an.

### 4. Optional: Docker lokal testen

```bash
docker build -t twitch-studio .
docker run --rm -p 8787:8787 -e NODE_ENV=production -e TWITCH_STREAM_KEY= twitch-studio
```

Danach `http://localhost:8787/api/health`, `/api/stream/status` und `/play` öffnen. Für einen echten lokalen Teststream auf einem Linux-Rechner mit X11/Xvfb können `TWITCH_STREAM_KEY`, `TWITCH_CHANNEL`, `TWITCH_BOT_USERNAME` und `TWITCH_BOT_OAUTH_TOKEN` mitgegeben werden. Das Image enthält `server.ts`, `arena.ts`, `audio.ts`, `streamer.ts`, `twitchChat.ts`, `db.ts`, `elo.ts`, `games.ts`, `src/engine` und `src/types.ts` sowie `ffmpeg`, `yt-dlp`, `chromium`, `xvfb` und Fonts inklusive `font-noto-emoji`.

### 5. Deployment prüfen

- **Healthcheck:** `curl https://<service-name>.onrender.com/api/health`
- **Stream-Status:** `curl https://<service-name>.onrender.com/api/stream/status`
- **Chat-Status:** `curl https://<service-name>.onrender.com/api/chat/status`
- **Arena-Show:** `curl https://<service-name>.onrender.com/api/arena | head`
- **Live-Bühne:** `https://<service-name>.onrender.com/live` im Browser öffnen; dort laufen die autonome 50-Spiele-Arena, der Visualizer und die Musik-Queue.
- **OBS-Browserquelle (optional):** `https://<service-name>.onrender.com/live` als Browserquelle (1280×720) einfügen — die Show läuft unabhängig davon, ob Studio/Lobby/Browser-Tabs geöffnet sind. Der Server-Stream rendert dieselbe Seite selbst in Chromium.
- **Twitch-Chat testen:** Im Twitch-Chat `!help`, `!arena`, `!lobby`, `!queue` und `!sr https://youtu.be/...` schreiben; neue Runden werden automatisch mit Arena- und Lobby-Link angekündigt.
- **Automatische Tests:** `npm run typecheck && npm run lint && npm test && npm run build`

### Troubleshooting für Render

| Problem | Ursache / Lösung |
| --- | --- |
| Build schlägt fehl oder Docker-Image startet nicht | Render-Logs öffnen. Der Service muss **Runtime: Docker** mit `Dockerfile` im Root nutzen; `render.yaml` verwenden oder manuell umstellen. Bei einem fehlgeschlagenen Deploy bleibt oft die letzte erfolgreiche Instanz aktiv – die alte Version kann dann weiterlaufen, obwohl der neue Build Fehler gemeldet hat. Erst ein grüner Deploy ersetzt sie. |
| `/api/stream/status` zeigt `unavailable` | Im Image fehlen `ffmpeg`, `Xvfb` oder Chromium, oder `FFMPEG_BIN`/`XVFB_BIN`/`CHROMIUM_BIN` zeigen auf falsche Pfade. Das mitgelieferte Dockerfile installiert die Pakete; kein Node-Runtime-Deployment verwenden. |
| Stream startet nicht / bleibt `not_configured` | `TWITCH_STREAM_KEY` fehlt oder ist leer. Key ohne `rtmp://` und ohne `oauth:` eintragen. Ohne `AUTO_STREAM=true` muss der Stream im Studio oder per `/api/stream/start` gestartet werden. |
| Stream bricht ab / Render startet Container neu | Instance-Typ **Standard** (2 GB) verwenden; Starter/Free mit 512 MB reicht für Chromium + FFmpeg nicht. Logs auf `[stream]`-Fehler prüfen; der Supervisor startet die Pipeline automatisch mit Backoff neu. |
| Chat-Bot verbindet nicht | `TWITCH_CHANNEL`, `TWITCH_BOT_USERNAME` und `TWITCH_BOT_OAUTH_TOKEN` prüfen; Token braucht `chat:read` und `chat:edit`, Kanalname ohne `#`. `/api/chat/status` zeigt `lastError` und `joined`. |
| Chat-Links zeigen auf localhost | `PUBLIC_URL` auf die öffentliche URL setzen (auf Render wird `RENDER_EXTERNAL_URL` automatisch genutzt). |
| `/api/stream/start` liefert 403 | `ADMIN_TOKEN` ist gesetzt; Header `x-admin-token` oder `Authorization: Bearer <token>` mitsenden. Im Studio fragt die UI nach dem Token. |
| `/play` oder `/lobby` liefert 404, aber `/api/health` funktioniert | `NODE_ENV=production` fehlt (Dockerfile setzt es); im Docker-Image wird `dist/` ausgeliefert. |
| Frontend lädt, aber API/Socket-Verbindung schlägt fehl | `VITE_STUDIO_SERVER` muss leer sein, damit das Frontend Same-Origin nutzt. Falls gesetzt: löschen und **neu deployen** (Vite backt die Variable beim Build ein). |
| Healthcheck wird grün, aber WebSocket verbindet nicht | Prüfen, ob wirklich der Render-Service selbst aufgerufen wird (nicht localhost). Render unterstützt WebSockets auf Web Services automatisch; `CORS_ORIGIN` leer lassen oder auf die Render-URL setzen. |
| Daten sind nach Deploy/Neustart weg | Ohne `TURSO_DATABASE_URL` ist der Speicher flüchtig. Turso konfigurieren (siehe oben). |
| Twitch-Login schlägt fehl | Callback-URL in der Twitch-App auf `https://<service-name>.onrender.com/twitch/callback` setzen und `TWITCH_CLIENT_ID`/`TWITCH_CLIENT_SECRET` in Render eintragen. |
| Build schlägt fehl mit „Cannot find module …/src/engine“ | Branch ist nicht aktuell oder Dateien unter `src/engine/` fehlen im Git-Repo. `git status` prüfen und committen/pushen. |
| Lokal unter Termux: Vite oder Streaming startet nicht | Workaround aus dem Abschnitt „Hinweis für Termux/Android“ ausführen. Termux hat kein `ffmpeg`/`Xvfb`/Chromium für den echten RTMP-Stream; dafür Render/Docker (Linux) verwenden. |

## Produktionsgrenzen

- Die Videoveröffentlichung zu Twitch läuft serverseitig über Xvfb + Chromium (`/live`) + FFmpeg/RTMP; das Docker-Image bringt dafür `ffmpeg`, `chromium` und `xvfb` mit. Auf Hosting-Umgebungen ohne diese Werkzeuge meldet `/api/stream/status` den Zustand `unavailable` inklusive fehlender Tools.
- Twitch OAuth tauscht den Authorization Code serverseitig; der Chat-Bot nutzt Twitch-IRC über TLS mit Auto-Reconnect. Refresh-Token-Rotation, Token-Persistenz sowie Stream-Titel/Kategorie-API sind noch nicht implementiert.
- Alle 50 Katalogspiele sind als echte, spielbare Engines umgesetzt; einige komplexe Brettspiele sind bewusst kompakte Varianten (z. B. Schach Blitz ohne Rochade/En Passant, Backgammon-Race, Go 9x9 mit Zuglimit).
- Replays werden als Spielstand plus Aktionsliste gespeichert und angezeigt; ein animierter Schritt-für-Schritt-Replay-Player ist noch nicht umgesetzt.
- Musik wird serverseitig als YouTube-URL validiert und in der Queue verwaltet; die eigentliche Wiedergabe öffnet YouTube und muss mit den jeweiligen Rechten und Plattformregeln konform sein.
- Ein getrennter Preview/Program-Studio-Modus und Rich-Text-Formatierung sind noch nicht umgesetzt.

## Tests & CI

`npm test` führt Unit-Tests für Elo-Berechnung und Spiele-Katalog, einen Engine-Test (alle 50 Spiele werden deterministisch per Bot bis zum Ende gespielt), Show-Tests (50 eindeutige Erscheinungsbilder, kompletter 50-Spiele-Durchlauf der Arena, beschleunigte 12-Stunden-Simulation mit 43.200 Server-Ticks und begrenztem Speicher), Twitch-Tests (IRC-Parser, `!sr`/`!queue`/`!arena`/`!lobby`/`!help`, Arena-/Lobby-Rundenlink, Streamer-Lebenszyklus mit Fake-Pipeline, Autostart-Standard, Auto-Restart nach FFmpeg-Absturz und Key-Redaction) sowie Integrationstests gegen einen echten Serverprozess (REST, Match-Actions inklusive Validierung/Elo/Replay, Challenges, Musik, Szenen, Socket.IO/Chat, Admin-Token-Schutz für Stream-Start/Stop und Arena ohne verbundene Clients) aus. `.github/workflows/ci.yml` führt Typecheck, Lint, Tests und Build auf Ubuntu mit Node 22 aus. Für einen echten Echtzeit-Dauerlauf dient `npm run soak` (Standard 60 s; mit `SOAK_MS=43200000 npm run soak` 12 Stunden, inklusive Health-, Arena- und RSS-Überwachung).
