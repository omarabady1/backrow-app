// After the installer is signed, its bytes change: rebuild the blockmap and latest.yml so
// self-updates check the signed file. Usage: node scripts/finish-signed.mjs <release dir> <version>
import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
// electron-builder's own blockmap writer, so the format matches what electron-updater reads.
const { buildBlockMap } = require("app-builder-lib/out/targets/blockmap/blockmap.js");

const [dir, version] = process.argv.slice(2);
if (!dir || !version) throw new Error("Usage: finish-signed.mjs <release dir> <version>");
const name = "BackRow-Setup.exe";
const exe = join(dir, name);

const info = await buildBlockMap(exe, "gzip", `${exe}.blockmap`);
await writeFile(
  join(dir, "latest.yml"),
  [
    `version: ${version}`,
    "files:",
    `  - url: ${name}`,
    `    sha512: ${info.sha512}`,
    `    size: ${info.size}`,
    `path: ${name}`,
    `sha512: ${info.sha512}`,
    `releaseDate: '${new Date().toISOString()}'`,
    "",
  ].join("\n"),
);
console.log(`latest.yml and blockmap rebuilt for the signed ${name} (${info.size} bytes)`);
