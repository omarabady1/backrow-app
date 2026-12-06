import { useEffect } from "react";
import { backrow } from "./desktop";
import { DownloadsPage } from "./DownloadsPage";
import { HomePage } from "./HomePage";
import { RoomPage } from "./RoomPage";
import { WebsitePage } from "./WebsitePage";

// Routes: /r/CODE is a room, /downloads lists the app's downloads, anything else is home.
// In a normal browser this is the website, which offers the app instead.
export function App() {
  // Invite links opened while the app runs come in here.
  useEffect(() => backrow?.onOpenPath((path) => location.assign(path)), []);

  const match = /^\/r\/([A-Z0-9]{6})\/?$/.exec(location.pathname);
  const room = match?.[1] ? { code: match[1], token: new URLSearchParams(location.hash.slice(1)).get("t") } : null;
  if (!backrow) return <WebsitePage room={room} />;
  if (room) return <RoomPage code={room.code} tokenFromLink={room.token} />;
  if (location.pathname === "/downloads") return <DownloadsPage />;
  return <HomePage />;
}
