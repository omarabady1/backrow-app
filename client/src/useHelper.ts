import { useCallback, useEffect, useState } from "react";
import { connectHelper } from "./helperClient";

export type HelperState =
  | { status: "checking" }
  | { status: "missing"; error: string }
  | { status: "ready"; version: string };

/** Finds and pairs with the helper on this PC, retrying every few seconds until it's there. */
export function useHelper(enabled: boolean): { helper: HelperState; retry: () => void } {
  const [helper, setHelper] = useState<HelperState>({ status: "checking" });
  const [attempt, setAttempt] = useState(0);
  const retry = useCallback(() => setAttempt((n) => n + 1), []);

  useEffect(() => {
    if (!enabled) return;
    let cancelled = false;
    let timer: number | undefined;
    connectHelper().then(
      (health) => !cancelled && setHelper({ status: "ready", version: health.version }),
      (error: unknown) => {
        if (cancelled) return;
        setHelper({ status: "missing", error: error instanceof Error ? error.message : String(error) });
        timer = window.setTimeout(() => setAttempt((n) => n + 1), 5000);
      },
    );
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [enabled, attempt]);

  return { helper, retry };
}
