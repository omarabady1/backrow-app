import type { ReactNode } from "react";

/** The Back Row mark: the screen in red, a front row in grey, and the back row lit. */
export function Mark() {
  return (
    <a className="mark" href="/" aria-label="Back Row, home">
      <svg viewBox="0 0 24 24" aria-hidden="true">
        <rect x="2" y="2" width="20" height="7" rx="2" fill="var(--accent)" />
        <rect x="3" y="12" width="5" height="4" rx="1.5" fill="#555" />
        <rect x="9.5" y="12" width="5" height="4" rx="1.5" fill="#555" />
        <rect x="16" y="12" width="5" height="4" rx="1.5" fill="#555" />
        <rect x="3" y="18" width="5" height="4" rx="1.5" fill="#fff" />
        <rect x="9.5" y="18" width="5" height="4" rx="1.5" fill="#fff" />
        <rect x="16" y="18" width="5" height="4" rx="1.5" fill="#fff" />
      </svg>
      <span className="mark-name">Back Row</span>
    </a>
  );
}

/** A stable hue per person, kept clear of the red that belongs to playback. */
function hueFor(id: string): number {
  let hash = 0;
  for (const ch of id) hash = (hash * 31 + ch.charCodeAt(0)) >>> 0;
  return 40 + (hash % 270);
}

export function Avatar({ id, name }: { id: string; name: string }) {
  const hue = hueFor(id);
  return (
    <span className="av" aria-hidden="true" style={{ background: `hsl(${hue} 28% 20%)`, color: `hsl(${hue} 70% 82%)` }}>
      {name.trim().charAt(0).toUpperCase() || "?"}
    </span>
  );
}

export function nameColor(id: string): string {
  return `hsl(${hueFor(id)} 70% 82%)`;
}

/** The two-panel lobby used outside a room: a film still on one side, the task on the other. */
export function Lobby({ children }: { children: ReactNode }) {
  return (
    <>
      <header className="bar">
        <Mark />
      </header>
      <main className="lobby">
        <figure className="still">
          <img src="/still.jpg" alt="A night scene under a stone colonnade: a woman in a yellow coat, a man waiting behind a pillar" />
          <figcaption>Charade (1963), public domain, Wikimedia Commons</figcaption>
        </figure>
        <section className="panel">{children}</section>
      </main>
    </>
  );
}

export const Icon = {
  play: (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path d="M8 5.5v13a1 1 0 0 0 1.5.86l11-6.5a1 1 0 0 0 0-1.72l-11-6.5A1 1 0 0 0 8 5.5z" />
    </svg>
  ),
  pause: (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <rect x="6" y="5" width="4" height="14" rx="1" />
      <rect x="14" y="5" width="4" height="14" rx="1" />
    </svg>
  ),
  back: (
    <svg className="i" viewBox="0 0 24 24" aria-hidden="true">
      <path d="M3 12a9 9 0 1 0 3-6.7L3 8" />
      <path d="M3 3v5h5" />
    </svg>
  ),
  forward: (
    <svg className="i" viewBox="0 0 24 24" aria-hidden="true">
      <path d="M21 12a9 9 0 1 1-3-6.7L21 8" />
      <path d="M21 3v5h-5" />
    </svg>
  ),
  stop: (
    <svg className="i" viewBox="0 0 24 24" aria-hidden="true">
      <rect x="6" y="6" width="12" height="12" rx="2" />
    </svg>
  ),
  fullscreen: (
    <svg className="i" viewBox="0 0 24 24" aria-hidden="true">
      <path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5" />
    </svg>
  ),
  link: (
    <svg className="i" viewBox="0 0 24 24" aria-hidden="true">
      <path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1" />
      <path d="M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1" />
    </svg>
  ),
  close: (
    <svg className="i" viewBox="0 0 24 24" aria-hidden="true">
      <path d="M6 6l12 12M18 6L6 18" />
    </svg>
  ),
};
