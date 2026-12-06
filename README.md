# WatchParty

Private watch parties for a few friends. Each person streams the video through their own
WatchParty Helper; the server only carries rooms, sync and chat.

## Layout

- `shared/` message types and constants used by every part
- `server/` Cloudflare Worker: `/healthz`, the WebSocket at `/ws`, and the web app's files
- `client/` React + Vite web app (bare screens; design comes later)
- `helper/` the local helper, listening on `127.0.0.1:47800` (skeleton for now)

## Commands

```
npm install
npm run build        # needed once so the Worker can serve client/dist
npm run dev:server   # Worker on :8790 (also serves the built app)
npm run dev:client   # app with hot reload on :5173, forwards /ws to :8790
npm run dev:helper   # helper on 127.0.0.1:47800
npm test             # build + vitest
npm run lint
npm run typecheck
```

## Deploy (Cloudflare Workers, free plan, no card)

```
npx wrangler login   # once, opens the browser to approve
npm run deploy       # builds and publishes to https://watchparty.<your-subdomain>.workers.dev
```
