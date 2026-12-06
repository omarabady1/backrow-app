import { createRequire } from "node:module";
import { HELPER_HOST, HELPER_PORT } from "@watchparty/shared";
import { createHelper } from "./app.js";

const { version } = createRequire(import.meta.url)("../package.json") as { version: string };

// Bound to 127.0.0.1 only, so nothing else on the network can reach it.
createHelper(version).listen(HELPER_PORT, HELPER_HOST, () => {
  console.log(`WatchParty Helper ${version} on http://${HELPER_HOST}:${HELPER_PORT}`);
});
