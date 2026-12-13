
# Twitch Studio Development Progress

## 1. OBS-ÄHNLICHER STUDIO-EDITOR
- [ ] Erweiterte Szenen-Verwaltung (Szenen-CRUD, Sortierung, Duplizieren)
- [ ] Alle Quellenarten implementieren (Kamera, Mikro, Browser, etc.)
- [ ] Drag & Drop + Resize + Rotation (Touch & Mouse)
- [ ] Ebenen-Management (Vorne/Hinten, Sperren, Sichtbarkeit)
- [ ] Studio-Modus (Preview vs. Program)
- [x] Turso-Speicherung für Szenen & Layouts
- [ ] Erweiterte Textformatierung

## 2. KAMERA, AUDIO UND BILDÜBERTRAGUNG
- [ ] Web Audio Graph Integration
- [ ] Mikrofon-Pegel & Fader (RMS/Peak)
- [ ] Kamera- & Bildschirmfreigabe-Integration
- [ ] Noise-Suppression & Monitoring Optionen
- [ ] Berechtigungs-Handling & Gerätewechsel

## 3. STREAMING UND TWITCH
- [ ] Twitch OAuth (Authorization Code Flow) + Refresh Token
- [ ] Twitch API Integration (Status, Title, Category)
- [ ] Twitch Chat Integration (EventSub/IRC)
- [ ] !sr-Queue System
- [ ] Command Handler (!lobby, !match, etc.)
- [ ] FFmpeg Media-Pfad (RTMP Ingest/Egress)

## 4. BACKEND-ARCHITEKTUR
- [x] Basis Express + Socket.IO
- [x] Vollständige Datenmodelle (User, Match, Replay, etc.)
- [x] Zod-Validierung für alle Inputs
- [ ] Rate-Limiting & Security
- [ ] Graceful Shutdown & Health Checks

## 5. MATCHMAKING UND LOBBY
- [ ] Vollständiger Challenge-Workflow (Request/Accept/Decline)
- [ ] Spieler-Profile (Elo History, Stats)
- [ ] Inaktivitätserkennung (Heartbeats)
- [ ] Rejoin-Logik & Match-Recovery

## 6. DIE 50 SPIELE
- [ ] Spiel-Engine Interface (Match/Player/Turn)
- [ ] Referenz-Spiel Implementierung
- [ ] Ausrollen der 50 Spiele (modular)
- [ ] Server-seitige Validierung & Replays

## 7. MUSIK UND AUDIO-VISUALIZER
- [ ] YouTube-SR Integration & Rechteprüfung
- [ ] Web Audio Visualizer (Presets: Bar, Circle, etc.)
- [ ] Visualizer als Szenen-Quelle

## 8. REPLAY UND SPEICHERUNG
- [ ] JSON-basierter Replay-Standard
- [ ] Replay-Viewer in der Arena

## 9. DESIGN & RESPONSIVENESS
- [ ] iPad-Optimierung (Touch-Targets, Layout)
- [ ] Hoch-DPI Support
- [ ] Barrierefreiheit (Labels, Focus)

## 10. TESTS & QUALITÄT
- [ ] Unit-Tests (Elo, Logic)
- [ ] API- & Socket-Tests
- [x] Build & Linting Fixes

## 11. DEPLOYMENT
- [ ] Render-Konfiguration
- [ ] Docker-Finalisierung
- [ ] CI/CD (GitHub Actions)
