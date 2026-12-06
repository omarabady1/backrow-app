import { useEffect, useState } from "react";
import { parseServerMessage, type ClientMessage } from "@watchparty/shared";

export type ConnectionStatus = "connecting" | "connected" | "disconnected";

const PING_INTERVAL_MS = 10_000;
const RECONNECT_DELAY_MS = 2_000;

function socketUrl(): string {
  const protocol = location.protocol === "https:" ? "wss:" : "ws:";
  return `${protocol}//${location.host}/ws`;
}

/** Keeps a WebSocket open to the server, reconnecting after drops, and measures round-trip time. */
export function useServerConnection(): { status: ConnectionStatus; roundTripMs: number | null } {
  const [status, setStatus] = useState<ConnectionStatus>("connecting");
  const [roundTripMs, setRoundTripMs] = useState<number | null>(null);

  useEffect(() => {
    let socket: WebSocket;
    let pingTimer: number | undefined;
    let reconnectTimer: number | undefined;
    let closed = false;

    const send = (message: ClientMessage) => socket.send(JSON.stringify(message));

    const open = () => {
      setStatus("connecting");
      socket = new WebSocket(socketUrl());
      socket.onopen = () => {
        setStatus("connected");
        const ping = () => send({ type: "ping", clientTime: performance.now() });
        ping();
        pingTimer = window.setInterval(ping, PING_INTERVAL_MS);
      };
      socket.onmessage = (event: MessageEvent<string>) => {
        const message = parseServerMessage(event.data);
        if (message?.type === "pong") {
          setRoundTripMs(Math.round(performance.now() - message.clientTime));
        }
      };
      socket.onclose = () => {
        window.clearInterval(pingTimer);
        if (closed) return;
        setStatus("disconnected");
        reconnectTimer = window.setTimeout(open, RECONNECT_DELAY_MS);
      };
    };

    open();
    return () => {
      closed = true;
      window.clearInterval(pingTimer);
      window.clearTimeout(reconnectTimer);
      socket.close();
    };
  }, []);

  return { status, roundTripMs };
}
