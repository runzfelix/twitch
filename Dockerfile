FROM node:22-alpine AS build
WORKDIR /app
COPY package*.json ./
RUN npm ci
COPY . .
RUN npm run build

FROM node:22-alpine
WORKDIR /app
ENV NODE_ENV=production PORT=8787
# Runtime tools for the always-on Twitch RTMP stream:
# Xvfb + Chromium render /live, FFmpeg captures it and publishes to Twitch.
# Fonts (incl. Noto Color Emoji) keep game symbols readable in the stream.
# Font packages are optional so a missing package can never break the deploy.
RUN apk add --no-cache ffmpeg chromium xvfb yt-dlp ca-certificates \
  && (apk add --no-cache font-noto-emoji || true) \
  && (apk add --no-cache font-dejavu || apk add --no-cache font-liberation || true)
COPY package*.json ./
RUN npm ci --omit=dev && npm cache clean --force
COPY --from=build /app/dist ./dist
COPY --from=build /app/server.ts ./server.ts
COPY --from=build /app/arena.ts ./arena.ts
COPY --from=build /app/audio.ts ./audio.ts
COPY --from=build /app/streamer.ts ./streamer.ts
COPY --from=build /app/twitchChat.ts ./twitchChat.ts
COPY --from=build /app/db.ts ./db.ts
COPY --from=build /app/elo.ts ./elo.ts
COPY --from=build /app/games.ts ./games.ts
COPY --from=build /app/src/engine ./src/engine
COPY --from=build /app/src/types.ts ./src/types.ts
COPY --from=build /app/tsconfig.json ./tsconfig.json
COPY --from=build /app/tsconfig.app.json ./tsconfig.app.json
COPY --from=build /app/tsconfig.node.json ./tsconfig.node.json
EXPOSE 8787
HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
  CMD wget -qO- "http://127.0.0.1:${PORT:-8787}/api/health" || exit 1
CMD ["npm", "start"]
