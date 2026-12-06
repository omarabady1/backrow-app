// Packages the helper as one Windows .exe (a Node single executable application):
// dist/BackRowHelper.exe. Run on Windows.
import { execFileSync } from "node:child_process";
import { copyFile, readFile, stat, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";

const dist = (name) => fileURLToPath(new URL(`../dist/${name}`, import.meta.url));
const run = (cmd, args) => execFileSync(cmd, args, { stdio: "inherit" });

run(process.execPath, [fileURLToPath(new URL("./build.mjs", import.meta.url)), "--packaged"]);

// FFmpeg rides inside the .exe; the helper unpacks it on first run (see src/ffmpeg.ts).
const ffmpeg = fileURLToPath(new URL("../vendor/ffmpeg.exe", import.meta.url));
if (!(await stat(ffmpeg).catch(() => null))) {
  throw new Error("helper/vendor/ffmpeg.exe is missing: run `npm run fetch-ffmpeg -w helper` first");
}

await writeFile(
  dist("sea-config.json"),
  JSON.stringify({
    main: dist("helper.cjs"),
    output: dist("sea-prep.blob"),
    disableExperimentalSEAWarning: true,
    assets: { "ffmpeg.exe": ffmpeg },
  }),
);
run(process.execPath, ["--experimental-sea-config", dist("sea-config.json")]);

const exe = dist("BackRowHelper.exe");
await copyFile(process.execPath, exe);
run(process.execPath, [
  fileURLToPath(new URL("../../node_modules/postject/dist/cli.js", import.meta.url)),
  exe,
  "NODE_SEA_BLOB",
  dist("sea-prep.blob"),
  "--sentinel-fuse",
  "NODE_SEA_FUSE_fce680ab2cc467b6e072b8b5df1996b2",
]);

// Mark the .exe as a windowed app so no console window opens; it lives in the tray.
const bytes = await readFile(exe);
const peOffset = bytes.readUInt32LE(0x3c);
if (bytes.toString("latin1", peOffset, peOffset + 4) !== "PE\0\0") throw new Error("Not a PE file");
const SUBSYSTEM_OFFSET = peOffset + 24 + 68; // optional header + 68
const WINDOWS_GUI = 2;
bytes.writeUInt16LE(WINDOWS_GUI, SUBSYSTEM_OFFSET);
await writeFile(exe, bytes);
console.log(`Packaged ${exe}`);
