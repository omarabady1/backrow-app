/** The WatchParty Helper listens only on this machine, at this port. */
export const HELPER_HOST = "127.0.0.1";
export const HELPER_PORT = 47800;

export interface HelperHealth {
  app: "watchparty-helper";
  version: string;
}
