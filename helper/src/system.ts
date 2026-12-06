import { execFile, spawn } from "node:child_process";

// Small Windows integrations: opening links and folders, and starting with Windows.

export function openUrl(url: string): void {
  spawn("explorer.exe", [url], { detached: true, stdio: "ignore", windowsHide: true }).unref();
}

export function revealFolder(path: string): void {
  spawn("explorer.exe", [path], { detached: true, stdio: "ignore", windowsHide: true }).unref();
}

const RUN_KEY = String.raw`HKCU\Software\Microsoft\Windows\CurrentVersion\Run`;
const RUN_VALUE = "WatchPartyHelper";

/** The command that starts this helper: the .exe itself, or node and the script in development. */
function launchCommand(isPackaged: boolean): string {
  return isPackaged ? `"${process.execPath}"` : `"${process.execPath}" "${process.argv[1]}"`;
}

export function setStartWithWindows(enabled: boolean, isPackaged: boolean): void {
  const args = enabled
    ? ["add", RUN_KEY, "/v", RUN_VALUE, "/t", "REG_SZ", "/d", launchCommand(isPackaged), "/f"]
    : ["delete", RUN_KEY, "/v", RUN_VALUE, "/f"];
  execFile("reg.exe", args, { windowsHide: true }, () => {
    // Deleting a value that isn't there fails harmlessly.
  });
}
