import { fileURLToPath } from "node:url";
import { createApp } from "./app.js";

const port = Number(process.env.PORT ?? 3000);
const clientDir = fileURLToPath(new URL("../../client/dist", import.meta.url));

const server = createApp({ clientDir });
server.listen(port, () => {
  console.log(`WatchParty server listening on http://localhost:${port}`);
});

for (const signal of ["SIGINT", "SIGTERM"] as const) {
  process.on(signal, () => server.close(() => process.exit(0)));
}
