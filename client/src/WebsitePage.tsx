import { DEEP_LINK_SCHEME, DOWNLOAD_URL } from "@backrow/shared";
import { Lobby } from "./ui";

/**
 * The website: BackRow runs as a Windows app, so the site offers the download, and an invite
 * link opens the party in the app (or explains how to get it first).
 */
export function WebsitePage({ room }: { room: { code: string; token: string | null } | null }) {
  const appLink = room ? `${DEEP_LINK_SCHEME}://r/${room.code}${room.token ? `#t=${room.token}` : ""}` : null;
  return (
    <Lobby>
      <div>
        <h1>{room ? "You're invited to a movie night" : "Movie night, in sync"}</h1>
        <p className="lede">
          {room ? (
            <>
              A friend saved you a seat in room <b className="num">{room.code}</b>. BackRow plays the movie for everyone at
              exactly the same moment, with a chat stamped to the scene.
            </>
          ) : (
            <>
              BackRow plays one movie for you and a few friends at exactly the same moment. Anyone can pause or skip, and
              every chat message is stamped with the scene it was about.
            </>
          )}
        </p>
      </div>
      <div className="actions">
        {appLink && (
          <a className="btn btn-pri btn-lg" href={appLink}>
            Open in BackRow
          </a>
        )}
        <a className={`btn btn-lg ${appLink ? "btn-out" : "btn-pri"}`} href={DOWNLOAD_URL}>
          Download for Windows
        </a>
      </div>
      <div className="helper-steps">
        <ol>
          <li>Download and run the installer. If Windows says it protected your PC, choose More info, then Run anyway.</li>
          <li>{appLink ? "Come back to this page and choose Open in BackRow." : "Start a party, then send friends the invite link."}</li>
        </ol>
        <p>BackRow keeps itself up to date. It runs on Windows 10 and 11.</p>
        <p>
          Free and open source (MIT).{" "}
          <a href="https://github.com/omarabady1/backrow-app">Source code</a> ·{" "}
          <a href="https://github.com/omarabady1/backrow-app#code-signing-policy">Code signing policy</a> ·{" "}
          <a href="https://github.com/omarabady1/backrow-app/blob/main/PRIVACY.md">Privacy</a>
        </p>
      </div>
    </Lobby>
  );
}
