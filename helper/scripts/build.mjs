// Bundles the helper into one CommonJS file: dist/helper.cjs.
// `--packaged` builds it for the .exe (logs to a file instead of the console).
import { build } from "esbuild";
import { readFile } from "node:fs/promises";

const packaged = process.argv.includes("--packaged");
const { version } = JSON.parse(await readFile(new URL("../package.json", import.meta.url), "utf8"));
const stub = (name) => new URL(`../stubs/${name}.js`, import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1");

await build({
  entryPoints: [new URL("../src/index.ts", import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1")],
  outfile: new URL("../dist/helper.cjs", import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1"),
  bundle: true,
  platform: "node",
  format: "cjs",
  target: "node22",
  logLevel: "warning",
  // WebRTC and uTP need native modules; the helper uses plain TCP peers instead.
  alias: { "webrtc-polyfill": stub("webrtc-polyfill"), "utp-native": stub("utp-native") },
  define: {
    HELPER_VERSION: JSON.stringify(version),
    IS_PACKAGED: String(packaged),
    "import.meta.url": "__importMetaUrl",
  },
  banner: { js: "const __importMetaUrl = require('node:url').pathToFileURL(__filename).href;" },
});
console.log(`Built dist/helper.cjs (${packaged ? "packaged" : "development"})`);
