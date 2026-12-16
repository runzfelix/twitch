# Twitch Studio

Browser-basiertes Streaming-Studio und Arena-Lobby im OBS-Stil mit 50 vollständig spielbaren Minigames, gebaut mit React 19, TypeScript, Vite, Express 5, Socket.IO, Zod und optional Turso/libSQL.

## Enthaltene Features

### Studio (`/`)
- OBS-artiger Workspace mit Szenenliste, Quellenliste, 16:9-Bühne und Eigenschaften-Panel
- Szenen-CRUD, Umbenennen, Sortieren, Duplizieren und Löschen
- Standard-Szene „Live Arena (OBS)“ als 1280×720-Browserquelle auf `/live`; weitere Szenen für Kamera, Chat, Musik und Lobby
- Quellen: Kamera, Mikrofon, Bildschirm, Chat, Timer, Musik-Visualizer, Text, Video, Bild und Browser
- Drag & Drop, Resize und Rotation per Maus oder Touch, Pfeiltasten-Nudging und Entf-Shortcut
- Ebenen-Management (Vordergrund/Hintergrund), Sperren, Sichtbarkeit, Deckkraft und Rotation
- Szenen werden lokal im `localStorage` gespeichert und können über die API in Turso/Server gespeichert und geladen werden
- Medien-Mixer: Kamera, Bildschirmfreigabe und Mikrofon mit Geräteauswahl, Fehlerbehandlung und RMS-Pegelanzeige
- Musik-Queue mit YouTube-URL-Prüfung und Visualizer-Presets (Balken, Kreis, Welle)
- Twitch-Status und OAuth-Login/Callback-Flow (Konfiguration über Server-Umgebungsvariablen)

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
- Server-autonome Arena: Bot-gegen-Bot-Matches laufen dauerhaft auf dem Server weiter, auch wenn kein Browser, Tab oder Socket verbunden ist
- Automatischer Rundlauf durch alle 50 Spiele mit eigenem Erscheinungsbild pro Spiel: 50 eindeutige Farbpaletten, Szenennamen und animierte Hintergrundmuster (Grid, Ringe, Balken, Wellen, Sterne, Orbit, Diamanten, Dreiecke, Regen, Tunnel)
- Großer Live-Visualizer als Fullscreen-Canvas, Spielbrett in Echtzeit, Arena-Legende, letzte Matches und Vorschau der nächsten Spiele
- Reconnect-fähige Socket.IO-Verbindung inklusive HTTP-Fallback, damit die Szene nach Verbindungsabbrüchen automatisch weiterläuft
- Direkt als OBS-Browserquelle nutzbar: `https://<dein-service>.onrender.com/live` (1280×720 oder 1920×1080, Browserquelle auf 100 %)

### Backend
- REST-API mit Zod-Validierung für alle Eingaben
- Socket.IO-Echtzeitereignisse für Spieler, Matches (`match:update`, `match:finished`), Herausforderungen, Musik, Szenen, Chat und Arena (`arena:update`)
- Rate-Limiting, Security-Header, CORS, begrenzte Body-Größe, JSON-404/Error-Handler und Graceful Shutdown
- Speicherbegrenzung für Dauerbetrieb: alte abgeschlossene Matches, Musikwünsche und Herausforderungen werden automatisch aufgeräumt (konfigurierbar über `MAX_*`-Variablen)
- Turso-Persistenz, sobald `TURSO_DATABASE_URL` gesetzt ist, inklusive Schema-Erstellung und Laden des Zustands beim Start; sonst In-Memory-Betrieb
- Health-Endpunkt `/api/health` inklusive Arena-Status; separater Arena-Snapshot unter `/api/arena`

## Voraussetzungen

- Node.js 22+
- npm
- Git (für den Push zu GitHub)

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
- `LOBBY_URL` (optional, Anzeige-Link in der UI, z. B. `https://<dein-service>.onrender.com/lobby`)
- `RATE_LIMIT_MAX` (Standard `600` Requests/Minute/IP)
- `PLAYER_INACTIVITY_MS` (Standard `300000`)
- `ARENA_ENABLED` (Standard `true`; server-autonome Arena ein/aus)
- `ARENA_STEP_MS` (Standard `1100` ms pro Bot-Aktion; für Tests heruntersetzbar, Minimum 25 ms)
- `MAX_FINISHED_MATCHES`, `MAX_MUSIC_QUEUE`, `MAX_CHALLENGES` (Standard `250`, `200`, `300`; Speicherobergrenzen für Dauerbetrieb)
- `TWITCH_CLIENT_ID`, `TWITCH_CLIENT_SECRET`, `TWITCH_CHANNEL`, `TWITCH_STREAM_KEY`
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
| GET | `/api/twitch/status`, `/api/twitch/login` | Twitch-Status/OAuth-Start |
| POST | `/api/twitch/callback` | Twitch-Authorization-Code-Austausch |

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
4. Render liest `render.yaml` und zeigt den Service `twitch-studio` an. Klicke auf **Apply**.
5. Render baut mit `npm install && npm run build` und startet mit `npm start`. Die Datei setzt bereits `NODE_ENV=production`, `NODE_VERSION=22` und den Healthcheck `/api/health`.
6. Warte auf den Status **Live** (der erste Build dauert ca. 1–3 Minuten).
7. Öffne die angezeigte URL `https://<service-name>.onrender.com`. Prüfe:
   - `https://<service-name>.onrender.com/api/health` liefert eine JSON-Erfolgsmeldung.
   - `https://<service-name>.onrender.com/play` zeigt die Spieleauswahl.
   - `https://<service-name>.onrender.com/lobby` zeigt die Lobby.

Falls du optionale Variablen wie Twitch oder Turso brauchst: Im Render-Dashboard den Service öffnen → **Environment** → **Add Environment Variable** → speichern; Render deployt automatisch neu.

### 2. Variante B: Manueller Web Service (ohne `render.yaml`)

1. Render-Dashboard → **New +** → **Web Service**.
2. Repository `runzfelix/twitch` verbinden. Branch `ki-bearbeitung` (oder `main` nach Merge) auswählen.
3. Einstellungen setzen:
   - **Name:** `twitch-studio` (oder frei wählbar)
   - **Root Directory:** leer lassen
   - **Runtime:** Node
   - **Build Command:** `npm install && npm run build`
   - **Start Command:** `npm start`
   - **Health Check Path:** `/api/health`
4. Unter **Environment Variables** diese Werte anlegen:

   | Key | Value | Pflicht? |
   | --- | --- | --- |
   | `NODE_ENV` | `production` | Ja – sonst wird das gebaute Frontend nicht ausgeliefert |
   | `NODE_VERSION` | `22` | Empfohlen |
   | `VITE_STUDIO_SERVER` | leer lassen | Nein – Same-Origin nutzen |
   | `LOBBY_URL` | `https://<service-name>.onrender.com/lobby` | Optional |
   | `TURSO_DATABASE_URL` | Turso-Datenbank-URL | Optional |
   | `TURSO_AUTH_TOKEN` | Turso-Token | Optional |
   | `TWITCH_CLIENT_ID` / `TWITCH_CLIENT_SECRET` / `TWITCH_CHANNEL` / `TWITCH_STREAM_KEY` | Twitch-Werte | Optional |

   `PORT` **nicht** manuell setzen – Render injiziert den Port automatisch.
5. Instance Type wählen (Free/Starter) und auf **Create Web Service** klicken.
6. Logs beobachten, bis `Your service is live` erscheint. Danach `/api/health` und `/play` im Browser testen.

### 3. Optional: Turso-Datenbank für dauerhafte Daten

Ohne Datenbank läuft alles In-Memory: Nach einem Neustart oder Spin-down sind Spieler, Matches und Szenen weg. Für dauerhafte Speicherung:

1. Auf [turso.tech](https://turso.tech) anmelden, Datenbank anlegen und URL + Auth-Token kopieren.
2. In Render unter **Environment** `TURSO_DATABASE_URL` und `TURSO_AUTH_TOKEN` setzen.
3. Neu deployen. Der Server legt die Tabellen beim Start automatisch an.

### 4. Optional: Docker lokal testen

```bash
docker build -t twitch-studio .
docker run --rm -p 8787:8787 -e NODE_ENV=production twitch-studio
```

Danach `http://localhost:8787/api/health` und `http://localhost:8787/play` öffnen. Das Image kopiert `server.ts`, `db.ts`, `elo.ts`, `games.ts` sowie `src/engine` und `src/types.ts`, baut das Frontend und startet den Produktionsserver.

### 5. Deployment prüfen

- **Healthcheck:** `curl https://<service-name>.onrender.com/api/health`
- **Arena-Show:** `curl https://<service-name>.onrender.com/api/arena | head`
- **OBS-Browserquelle:** `https://<service-name>.onrender.com/live` als Browserquelle (1280×720 oder 1920×1080) einfügen — die Show läuft unabhängig davon, ob Studio/Lobby/Browser-Tabs geöffnet sind, und verbindet sich nach Netzwerkabbrüchen automatisch neu.
- **Spielekatalog:** `curl https://<service-name>.onrender.com/api/games | head`
- **Lokal gegen Bot spielen:** `/play` öffnen, Spiel wählen, Zug machen; Bot antwortet nach kurzer Verzögerung.
- **Online-Duell:** In zwei Browser-Tabs (oder Geräten) Spieler in `/lobby` anlegen, Herausforderung annehmen, in der Lobby bei einem aktiven Match auf **Spielen** klicken und abwechselnd Züge machen.
- **Automatische Tests:** `npm run typecheck && npm run lint && npm test && npm run build`

### Troubleshooting für Render

| Problem | Ursache / Lösung |
| --- | --- |
| Build schlägt fehl mit „vite: not found“ oder Rollup/Rolldown-Fehler | Sicherstellen, dass Build Command `npm install && npm run build` ist und `package-lock.json` gepusht wurde. Auf Render (Linux) kein Termux-Workaround nötig. |
| Build schlägt fehl mit „Cannot find module …/src/engine“ | Branch ist nicht aktuell oder Dateien unter `src/engine/` fehlen im Git-Repo. `git status` prüfen und committen/pushen. |
| `/play` oder `/lobby` liefert 404, aber `/api/health` funktioniert | `NODE_ENV=production` fehlt. In Render unter Environment ergänzen und neu deployen. |
| Healthcheck schlägt fehl / Service startet nicht | Render-Logs öffnen. Meist fehlt `PORT` (nicht setzen, Render liefert ihn) oder `npm start` wurde überschrieben. Start Command muss `npm start` sein. |
| Frontend lädt, aber API/Socket-Verbindung schlägt fehl | `VITE_STUDIO_SERVER` muss leer sein, damit das Frontend Same-Origin nutzt. Falls gesetzt: löschen und **neu deployen** (Vite backt die Variable beim Build ein). |
| Healthcheck wird grün, aber WebSocket verbindet nicht | Prüfen, ob wirklich der Render-Service selbst aufgerufen wird (nicht localhost). Render unterstützt WebSockets auf Web Services automatisch; `CORS_ORIGIN` leer lassen oder auf die Render-URL setzen. |
| Daten sind nach Deploy/Neustart weg | Ohne `TURSO_DATABASE_URL` ist der Speicher flüchtig. Turso konfigurieren (siehe oben). Render-Free-Instanzen schlafen bei Inaktivität ein. |
| Twitch-Login schlägt fehl | Callback-URL in der Twitch-App auf `https://<service-name>.onrender.com/twitch/callback` setzen und `TWITCH_*`-Variablen in Render eintragen. |
| Deploy hängt oder ist sehr langsam | Erster Build dauert wegen `npm install` und Vite-Build etwas. Logs auf Speicher-/Netzwerkfehler prüfen und ggf. einmal **Manual Deploy → Clear build cache & deploy** ausführen. |
| Lokal unter Termux: Vite startet nicht | Workaround aus dem Abschnitt „Hinweis für Termux/Android“ ausführen (`@rolldown/binding-wasm32-wasi@1.4.0` nachinstallieren). |

## Produktionsgrenzen

- Videoveröffentlichung zu Twitch benötigt eine serverseitige RTMP/WebRTC/FFmpeg-Media-Pipeline; ein Browser allein kann keinen Stream sicher publizieren.
- Twitch OAuth tauscht den Authorization Code serverseitig; Refresh-Token-Rotation, EventSub/IRC-Chatbot und Stream-Titel/Kategorie-API sind noch nicht implementiert.
- Alle 50 Katalogspiele sind als echte, spielbare Engines umgesetzt; einige komplexe Brettspiele sind bewusst kompakte Varianten (z. B. Schach Blitz ohne Rochade/En Passant, Backgammon-Race, Go 9x9 mit Zuglimit).
- Replays werden als Spielstand plus Aktionsliste gespeichert und angezeigt; ein animierter Schritt-für-Schritt-Replay-Player ist noch nicht umgesetzt.
- Musik wird serverseitig als YouTube-URL validiert und in der Queue verwaltet; die eigentliche Wiedergabe öffnet YouTube und muss mit den jeweiligen Rechten und Plattformregeln konform sein.
- Ein getrennter Preview/Program-Studio-Modus und Rich-Text-Formatierung sind noch nicht umgesetzt.

## Tests & CI

`npm test` führt Unit-Tests für Elo-Berechnung und Spiele-Katalog, einen Engine-Test (alle 50 Spiele werden deterministisch per Bot bis zum Ende gespielt), Show-Tests (50 eindeutige Erscheinungsbilder, kompletter 50-Spiele-Durchlauf der Arena, beschleunigte 12-Stunden-Simulation mit 43.200 Server-Ticks und begrenztem Speicher) sowie Integrationstests gegen einen echten Serverprozess (REST, Match-Actions inklusive Validierung/Elo/Replay, Challenges, Musik, Szenen, Socket.IO/Chat und Arena ohne verbundene Clients) aus. `.github/workflows/ci.yml` führt Typecheck, Lint, Tests und Build auf Ubuntu mit Node 22 aus. Für einen echten Echtzeit-Dauerlauf dient `npm run soak` (Standard 60 s; mit `SOAK_MS=43200000 npm run soak` 12 Stunden, inklusive Health-, Arena- und RSS-Überwachung).
