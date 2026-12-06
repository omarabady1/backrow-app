import {
  ClockSync,
  parseServerMessage,
  type ChatMessage,
  type ClientMessage,
  type CloseReason,
  type Member,
  type PlaybackState,
  type RoomSettings,
} from "@watchparty/shared";

export interface RoomSnapshot {
  connection: "connecting" | "open" | "reconnecting";
  joined: boolean;
  memberId: string | null;
  isHost: boolean;
  playback: PlaybackState | null;
  members: Member[];
  chat: ChatMessage[];
  settings: RoomSettings;
  closedReason: CloseReason | null;
  error: string | null;
  roundTripMs: number | null;
}

const PING_INTERVAL_MS = 10_000;
const MAX_RECONNECT_DELAY_MS = 10_000;

/**
 * One room's WebSocket: joins, reconnects with the same member id after drops,
 * keeps a server clock estimate, and holds the latest room state for React.
 */
export class RoomClient {
  private socket: WebSocket | null = null;
  private listeners = new Set<() => void>();
  private timers: number[] = [];
  private reconnectDelay = 1000;
  private stopped = false;
  readonly clock = new ClockSync();
  snapshot: RoomSnapshot = {
    connection: "connecting",
    joined: false,
    memberId: null,
    isHost: false,
    playback: null,
    members: [],
    chat: [],
    settings: { waitForBuffering: true },
    closedReason: null,
    error: null,
    roundTripMs: null,
  };

  constructor(
    private readonly code: string,
    private readonly join: Extract<ClientMessage, { type: "join" }>,
  ) {}

  start(): void {
    this.stopped = false;
    this.open();
  }

  stop(): void {
    this.stopped = true;
    this.clearTimers();
    this.socket?.close();
    this.socket = null;
  }

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  getSnapshot = (): RoomSnapshot => this.snapshot;

  /** Current time on the server's clock, in ms. */
  serverNow(): number {
    return Date.now() + this.clock.offset;
  }

  send(message: ClientMessage): void {
    if (this.socket?.readyState === WebSocket.OPEN) this.socket.send(JSON.stringify(message));
  }

  /** Sends a control action against the version this client last saw. */
  control(action: "play" | "pause" | "seek", positionSec: number): void;
  control(action: "stop"): void;
  control(action: "play" | "pause" | "seek" | "stop", positionSec = 0): void {
    const baseVersion = this.snapshot.playback?.version ?? 0;
    if (action === "stop") this.send({ type: "stop", baseVersion });
    else this.send({ type: action, positionSec: Math.max(0, positionSec), baseVersion });
  }

  private update(change: Partial<RoomSnapshot>): void {
    this.snapshot = { ...this.snapshot, ...change };
    for (const listener of this.listeners) listener();
  }

  private open(): void {
    const protocol = location.protocol === "https:" ? "wss:" : "ws:";
    const socket = new WebSocket(`${protocol}//${location.host}/ws/${this.code}`);
    this.socket = socket;

    socket.onopen = () => {
      this.reconnectDelay = 1000;
      this.update({ connection: "open", error: null });
      this.send(this.join);
      // A few quick pings first, so the clock estimate is good before playback starts.
      for (const delay of [0, 300, 600, 900]) this.timers.push(window.setTimeout(() => this.ping(), delay));
      this.timers.push(window.setInterval(() => this.ping(), PING_INTERVAL_MS));
    };

    socket.onmessage = (event: MessageEvent<string>) => {
      const message = parseServerMessage(event.data);
      if (!message) return;
      switch (message.type) {
        case "joined":
          return this.update({
            joined: true,
            memberId: message.memberId,
            isHost: message.isHost,
            playback: message.playback,
            members: message.members,
            chat: message.chat,
            settings: message.settings,
          });
        case "state":
          return this.update({ playback: message.playback });
        case "members":
          return this.update({ members: message.members });
        case "settings":
          return this.update({ settings: message.settings });
        case "chat":
          return this.update({ chat: [...this.snapshot.chat, message.message].slice(-500) });
        case "pong":
          this.clock.addSample(message.clientTime, message.serverTime, Date.now());
          return this.update({ roundTripMs: this.clock.roundTrip });
        case "closed":
          this.stopped = true;
          return this.update({ closedReason: message.reason });
        case "error":
          return this.update({ error: message.message });
        case "hello":
          return;
      }
    };

    socket.onclose = () => {
      if (this.socket !== socket) return;
      this.clearTimers();
      this.socket = null;
      if (this.stopped) return;
      this.update({ connection: "reconnecting", joined: false });
      this.timers.push(window.setTimeout(() => this.open(), this.reconnectDelay));
      this.reconnectDelay = Math.min(this.reconnectDelay * 2, MAX_RECONNECT_DELAY_MS);
    };
  }

  private ping(): void {
    this.send({ type: "ping", clientTime: Date.now() });
  }

  private clearTimers(): void {
    for (const t of this.timers) {
      window.clearTimeout(t);
      window.clearInterval(t);
    }
    this.timers = [];
  }
}
