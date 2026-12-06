import { spawn, type ChildProcess } from "node:child_process";
import { createInterface } from "node:readline";

// The tray icon is a small PowerShell script using Windows Forms, which every Windows PC has,
// so the helper needs no native modules. It talks over stdin and stdout, one line per message.
const SCRIPT = String.raw`
Add-Type -AssemblyName System.Windows.Forms, System.Drawing
$icon = New-Object System.Windows.Forms.NotifyIcon
$icon.Icon = [System.Drawing.SystemIcons]::Application
$icon.Text = "WatchParty Helper"
function Send($line) { [Console]::Out.WriteLine($line); [Console]::Out.Flush() }
$menu = New-Object System.Windows.Forms.ContextMenuStrip
[void]$menu.Items.Add("Open WatchParty Helper", $null, { Send "open" })
[void]$menu.Items.Add("Quit", $null, { Send "quit" })
$icon.ContextMenuStrip = $menu
$icon.add_DoubleClick({ Send "open" })
$icon.add_BalloonTipClicked({ Send "open" })
$icon.Visible = $true
$reader = [Console]::In
$pending = $reader.ReadLineAsync()
$timer = New-Object System.Windows.Forms.Timer
$timer.Interval = 250
$timer.add_Tick({
  while ($pending.IsCompleted) {
    $line = $pending.Result
    if ($line -eq $null -or $line -eq "exit") { $icon.Visible = $false; [System.Windows.Forms.Application]::Exit(); return }
    $parts = $line.Split([char]9)
    if ($parts[0] -eq "notify") { $icon.ShowBalloonTip(15000, $parts[1], $parts[2], [System.Windows.Forms.ToolTipIcon]::Info) }
    $script:pending = $reader.ReadLineAsync()
  }
})
$timer.Start()
[System.Windows.Forms.Application]::Run()
`;

export class Tray {
  private readonly process: ChildProcess;

  constructor(handlers: { onOpen(): void; onQuit(): void }) {
    const encoded = Buffer.from(SCRIPT, "utf16le").toString("base64");
    this.process = spawn(
      "powershell.exe",
      ["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-EncodedCommand", encoded],
      { stdio: ["pipe", "pipe", "ignore"], windowsHide: true },
    );
    this.process.on("error", () => {
      // No tray icon is not fatal: the helper still works, and the page is at 127.0.0.1:47800.
    });
    createInterface({ input: this.process.stdout! }).on("line", (line) => {
      if (line === "open") handlers.onOpen();
      if (line === "quit") handlers.onQuit();
    });
  }

  notify(title: string, text: string): void {
    const clean = (s: string) => s.replace(/[\t\r\n]/g, " ");
    this.process.stdin?.write(`notify\t${clean(title)}\t${clean(text)}\n`);
  }

  close(): void {
    this.process.stdin?.end("exit\n");
  }
}
