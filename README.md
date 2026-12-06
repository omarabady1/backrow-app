# WatchParty

Private watch parties for a few friends. Each person streams the video through their own
WatchParty Helper; the server only carries rooms, sync and chat.

## Layout

- `shared/` message types and constants used by every part
- `server/` Cloudflare Worker: `POST /api/rooms`, the room WebSocket at `/ws/<CODE>`, `/healthz`,
  and the web app's files. Each room is a Durable Object (`room.ts`); its rules live in
  `room-core.ts`, which has no Cloudflare APIs so it's tested in plain Node.
- `client/` React + Vite web app (bare screens; design comes later)
- `helper/` the WatchParty Helper: a Windows tray app on `127.0.0.1:47800` that downloads
  the room's torrent with WebTorrent and streams it to the browser while it downloads

## How sync works

The room's Durable Object owns one playback state (status, position, server time, version).
Anyone's play, pause, seek or stop goes to the room, which bumps the version and broadcasts
the new state to everyone. Clients estimate the server clock from ping/pong, follow the
expected position, nudge the playback rate for drift under 2 s, and seek beyond that. Anyone
stalled for over 2 s makes the room wait (the host can turn this off). Chat messages are stamped
with the room's movie time, and tapping a time seeks everyone there.

To try it, load any direct MP4 link, for example Big Buck Bunny (CC BY) from
`https://archive.org/download/BigBuckBunny_124/Content/big_buck_bunny_720p_surround.mp4`.
Two tabs need different origins (`localhost` and `127.0.0.1`) to count as two people.

## The helper

Browsers can't talk to normal BitTorrent peers, so each person runs the helper. The site asks it
to join the room's torrent and plays `http://127.0.0.1:47800/stream/<infoHash>/<file>`, which
supports seeking; pieces are fetched in playback order, and the rest of the file follows.
Upload is capped (50 KB/s by default). Only WatchParty's pages can use it: requests must be
addressed to 127.0.0.1, come from an allowed origin (`SITE_ORIGINS` in `shared/src/helper.ts`),
and carry the pairing token.

When a party ends, the helper asks whether to keep the file (tray notification, its own page at
http://127.0.0.1:47800, and the room's closing screen). Unanswered downloads are deleted after
7 days, unless "Always keep" is on. Data lives in `%LOCALAPPDATA%\WatchParty`.

`npm run package:helper` builds `helper/dist/WatchPartyHelper.exe` (a Node single executable).
It is unsigned, so Windows SmartScreen warns the first time.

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
