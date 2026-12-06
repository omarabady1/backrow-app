import { HomePage } from "./HomePage";
import { RoomPage } from "./RoomPage";

// Routes: /r/CODE is a room, anything else is the home page.
export function App() {
  const room = /^\/r\/([A-Z0-9]{6})$/.exec(location.pathname);
  if (room?.[1]) {
    const token = new URLSearchParams(location.hash.slice(1)).get("t");
    return <RoomPage code={room[1]} tokenFromLink={token} />;
  }
  return <HomePage />;
}
