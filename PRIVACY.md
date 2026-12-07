# BackRow privacy policy

BackRow has no accounts, no analytics and no ads. It sends nothing about you anywhere except
what it needs to do what you ask. This is everything it talks to:

- **The BackRow room server** (`backrow.omarabady44.workers.dev`, run on Cloudflare Workers).
  When you start or join a party it receives the display name you type, your chat messages,
  playback actions (play, pause, seek), download progress you share with the room, and subtitles
  you choose to share. A room is deleted 7 days after the last person leaves it. Like any
  web server, Cloudflare sees your IP address. [Cloudflare's privacy policy](https://www.cloudflare.com/privacypolicy/)
- **Other people sharing the same torrent.** When a party plays a torrent, your copy of BackRow
  downloads and shares it with other BitTorrent peers and trackers, who see your IP address and
  which torrent you are sharing. Upload is capped and stops when the party ends.
- **OpenSubtitles**, only when you search for or download subtitles: it receives the movie title
  you search for and the language. [OpenSubtitles' privacy policy](https://www.opensubtitles.com/en/privacy)
- **GitHub**, once when the app starts, to check for a newer version of BackRow.
  [GitHub's privacy statement](https://docs.github.com/site-policy/privacy-policies/github-general-privacy-statement)
- **Google Fonts**, for the app's typeface. [Google's privacy policy](https://policies.google.com/privacy)

Everything else stays on your PC: your settings, the parties you've joined, downloaded movies
and subtitles (in `%APPDATA%\BackRow`). Downloads you don't keep are deleted when the party ends
or 7 days later. Uninstalling BackRow from Windows Settings removes the app.

Questions: open an issue at https://github.com/omarabady1/backrow-app/issues.
