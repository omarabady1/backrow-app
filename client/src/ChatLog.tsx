import type { Ref } from "react";
import { formatTime, type ChatMessage } from "@backrow/shared";
import { Avatar, nameColor } from "./ui";

/** Chat messages, each stamped with the movie time; onJump makes the stamps take everyone there. */
export function ChatLog({
  messages,
  onJump,
  ref,
}: {
  messages: ChatMessage[];
  onJump?: ((sec: number) => void) | null;
  ref?: Ref<HTMLUListElement>;
}) {
  return (
    <ul className="msgs" ref={ref}>
      {messages.map((m) => (
        <li key={m.id}>
          <Avatar id={m.memberId} name={m.name} />
          <div className="meta">
            <b style={{ color: nameColor(m.memberId) }}>{m.name}</b>
            {onJump ? (
              <button className="stamp num" title="Take everyone to this moment" onClick={() => onJump(m.movieTimeSec)}>
                {formatTime(m.movieTimeSec)}
              </button>
            ) : (
              <span className="stamp num">{formatTime(m.movieTimeSec)}</span>
            )}
          </div>
          <p>{m.text}</p>
        </li>
      ))}
    </ul>
  );
}
