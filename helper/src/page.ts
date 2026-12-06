// The helper's own page at http://127.0.0.1:47800/: settings and downloads.
// Bare on purpose, like the rest of the app until the UI pass.

export function helperPage(token: string, version: string): string {
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<title>BackRow Helper</title>
</head>
<body>
<main>
<h1>BackRow Helper</h1>
<p>Version ${escapeHtml(version)}. Keep this running while you watch.</p>
<p><small>Includes <a href="https://ffmpeg.org">FFmpeg</a>, licensed under the
<a href="https://www.gnu.org/licenses/old-licenses/lgpl-2.1.html">LGPL 2.1</a>
(build from <a href="https://github.com/BtbN/FFmpeg-Builds">BtbN/FFmpeg-Builds</a>).</small></p>

<h2>Downloads</h2>
<p id="empty" hidden>Nothing downloaded yet.</p>
<ul id="downloads"></ul>

<h2>Settings</h2>
<form id="settings">
  <p><label>Upload limit (KB/s) <input id="upload" type="number" min="1" step="1" required></label></p>
  <p><label><input id="alwaysKeep" type="checkbox"> Always keep downloads (don't ask when a party ends)</label></p>
  <p><label><input id="startWithWindows" type="checkbox"> Start the helper with Windows</label></p>
  <p><button type="submit">Save</button> <span id="saved" role="status"></span></p>
</form>
</main>
<script>
const token = ${JSON.stringify(token)};
const api = (path, init = {}) =>
  fetch(path, { ...init, headers: { authorization: "Bearer " + token, "content-type": "application/json" } })
    .then(async (r) => { const body = await r.json(); if (!r.ok) throw new Error(body.error); return body; });

const size = (b) => b > 1e9 ? (b / 1e9).toFixed(1) + " GB" : (b / 1e6).toFixed(0) + " MB";
const day = (ms) => new Date(ms).toLocaleDateString(undefined, { weekday: "long", month: "short", day: "numeric" });

function button(label, onClick) {
  const b = document.createElement("button");
  b.textContent = label;
  b.onclick = () => onClick().then(render, (e) => alert(e.message));
  return b;
}

function render(list) {
  const ul = document.getElementById("downloads");
  ul.replaceChildren();
  document.getElementById("empty").hidden = list.length > 0;
  for (const d of list) {
    const li = document.createElement("li");
    const decide = (keep) => () => api("/downloads/" + d.infoHash, { method: "POST", body: JSON.stringify({ keep }) });
    const reveal = () => api("/downloads/" + d.infoHash + "/reveal", { method: "POST" }).then(() => list);
    li.append(d.name + " (" + size(d.sizeBytes) + ") ");
    if (d.state === "active") li.append("In use by a watch party.");
    if (d.state === "pending") {
      li.append("The party ended. Keep it? Otherwise it's deleted on " + day(d.deleteAt) + ". ");
      li.append(button("Keep", decide(true)), " ", button("Delete", decide(false)));
    }
    if (d.state === "kept") li.append("Kept. ", button("Show in folder", reveal), " ", button("Delete", decide(false)));
    ul.append(li);
  }
}

async function load() {
  render(await api("/downloads"));
  const s = await api("/settings");
  document.getElementById("upload").value = s.uploadLimitKBps;
  document.getElementById("alwaysKeep").checked = s.alwaysKeep;
  document.getElementById("startWithWindows").checked = s.startWithWindows;
}

document.getElementById("settings").onsubmit = async (event) => {
  event.preventDefault();
  try {
    await api("/settings", { method: "PUT", body: JSON.stringify({
      uploadLimitKBps: Number(document.getElementById("upload").value),
      alwaysKeep: document.getElementById("alwaysKeep").checked,
      startWithWindows: document.getElementById("startWithWindows").checked,
    }) });
    document.getElementById("saved").textContent = "Saved";
  } catch (e) {
    document.getElementById("saved").textContent = e.message;
  }
};

load();
setInterval(() => api("/downloads").then(render), 10000);
</script>
</body>
</html>`;
}

function escapeHtml(text: string): string {
  return text.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
}
