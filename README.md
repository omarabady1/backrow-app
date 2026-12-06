# WatchParty

Private watch parties for a few friends. Each person streams the video through their own
WatchParty Helper; the server only carries rooms, sync and chat.

## Layout

- `shared/` message types and constants used by every part
- `server/` Node + ws: serves the web app, `/healthz`, and the WebSocket at `/ws`
- `client/` React + Vite web app (bare screens; design comes later)
- `helper/` the local helper, listening on `127.0.0.1:47800` (skeleton for now)

## Commands

```
npm install
npm run dev:server   # server on :3000
npm run dev:client   # app on :5173, forwards /ws to :3000
npm run dev:helper   # helper on 127.0.0.1:47800
npm test             # build + vitest
npm run lint
npm run build && npm start
```

## Deploy

`render.yaml` describes one free Render web service. In Render, choose New > Blueprint and
pick this repo. Requires Node 22 or later.
