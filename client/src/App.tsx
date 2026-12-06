import { HomePage } from "./HomePage";
import { RoomPage } from "./RoomPage";

// Bare on purpose: the visual design comes later with the UI skill.
export function App() {
  const room = /^\/r\/([A-Z0-9]{6})$/.exec(location.pathname);
  if (room?.[1]) {
    const token = new URLSearchParams(location.hash.slice(1)).get("t");
    return <RoomPage code={room[1]} tokenFromLink={token} />;
  }
  return <HomePage />;
}
