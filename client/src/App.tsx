import { useServerConnection } from "./useServerConnection";

// Bare on purpose: the visual design comes later with the UI skill.
export function App() {
  const { status, roundTripMs } = useServerConnection();
  return (
    <main>
      <h1>WatchParty</h1>
      <p>
        Server: {status}
        {status === "connected" && roundTripMs !== null && ` (round trip ${roundTripMs} ms)`}
      </p>
    </main>
  );
}
