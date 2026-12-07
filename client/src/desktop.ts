import type { BackRowApi } from "@backrow/shared";

/** The desktop app's bridge, or null when this page is open in a normal browser (the website). */
export const backrow: BackRowApi | null = (window as { backrow?: BackRowApi }).backrow ?? null;

/**
 * The room server: the one the app found on start, or, for the website, the server that served
 * it. VITE_SERVER_ORIGIN points development builds at a local one.
 */
export const serverOrigin: string =
  (import.meta.env.VITE_SERVER_ORIGIN as string | undefined) ?? backrow?.serverOrigin ?? location.origin;

/** The bridge, for code that only runs inside the app. */
export function api(): BackRowApi {
  if (!backrow) throw new Error("This needs the BackRow app");
  return backrow;
}
