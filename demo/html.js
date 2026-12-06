export const htmlHeaders = {
  "content-type": "text/html; charset=utf-8",
  "cache-control": "no-store",
  "x-content-type-options": "nosniff",
  "referrer-policy": "no-referrer",
  "content-security-policy": "default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'self'",
};

export function esc(value) {
  return String(value ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

export function proHtml(value) {
  if (typeof value !== "string" || value.trim() === "") {
    return `<span class="blank" data-pro="blank">Blank</span>`;
  }
  return `<span data-pro="set">${esc(value.trim())}</span>`;
}

export function page({ kind, title, body }) {
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="referrer" content="no-referrer">
<title>${esc(title)}</title>
<style>
  :root {
    color-scheme: light;
    --ink: #1c1916;
    --muted: #5e574e;
    --line: #e3dcd2;
    --paper: #f7f4ef;
    --card: #fffcf8;
    --accent: ${kind === "artist" ? "#1d3d6e" : "#1f4d3a"};
  }
  * { box-sizing: border-box; }
  body {
    margin: 0;
    font-family: ui-sans-serif, system-ui, sans-serif;
    color: var(--ink);
    background: var(--paper);
    line-height: 1.45;
  }
  main { max-width: 46rem; margin: 0 auto; padding: 1.5rem 1.1rem 3rem; }
  h1 { margin: 0; font-size: 1.7rem; color: var(--accent); }
  h2 { margin: 1.4rem 0 0.5rem; font-size: 1.15rem; }
  h3 { margin: 0; font-size: 1.05rem; }
  p { margin: 0.35rem 0; }
  a { color: var(--accent); }
  .kicker, .meta { color: var(--muted); }
  .kicker { margin: 0 0 0.3rem; font-size: 0.8rem; letter-spacing: 0.04em; text-transform: uppercase; }
  .card, .song {
    background: var(--card);
    border: 1px solid var(--line);
    border-radius: 12px;
    padding: 0.9rem 1rem;
    margin-top: 0.8rem;
  }
  .song { margin-top: 0.7rem; }
  .head { display: flex; justify-content: space-between; gap: 0.75rem; align-items: baseline; }
  .badge {
    border: 1px solid var(--accent);
    color: var(--accent);
    border-radius: 999px;
    padding: 0.05rem 0.55rem;
    font-size: 0.78rem;
  }
  dl { display: grid; grid-template-columns: 9rem 1fr; gap: 0.3rem 0.7rem; margin: 0.6rem 0 0; }
  dt { color: var(--muted); }
  dd { margin: 0; }
  table { width: 100%; border-collapse: collapse; margin-top: 0.35rem; font-size: 0.92rem; }
  th, td { text-align: left; padding: 0.3rem 0.35rem 0.3rem 0; border-bottom: 1px solid var(--line); vertical-align: top; }
  th { font-size: 0.72rem; letter-spacing: 0.03em; text-transform: uppercase; color: var(--muted); }
  caption { caption-side: top; text-align: left; font-size: 0.8rem; font-weight: 650; color: var(--muted); }
  .blank {
    display: inline-block;
    min-width: 4rem;
    padding: 0.02rem 0.4rem;
    border: 1px dashed #b7aea3;
    border-radius: 6px;
    color: #6f675e;
    font-style: italic;
  }
  form { display: grid; gap: 0.45rem; margin-top: 0.75rem; }
  label { display: grid; gap: 0.15rem; font-size: 0.82rem; color: var(--muted); }
  input, select, button { font: inherit; color: var(--ink); }
  input, select { padding: 0.35rem 0.45rem; border: 1px solid var(--line); border-radius: 8px; background: white; }
  button {
    width: fit-content;
    background: var(--accent);
    color: white;
    border: 0;
    border-radius: 8px;
    padding: 0.4rem 0.75rem;
    cursor: pointer;
  }
  .row { display: grid; grid-template-columns: 1fr 1fr; gap: 0.5rem; }
  .notice, .error { padding: 0.5rem 0.7rem; border-radius: 8px; margin-top: 0.8rem; }
  .notice { background: #e7f2ec; }
  .error { background: #fff6f3; border: 1px solid #e3b4a8; }
  .hint { font-size: 0.85rem; color: var(--muted); }
  @media (max-width: 640px) {
    .row { grid-template-columns: 1fr; }
  }
</style>
</head>
<body>
<main>
${body}
</main>
</body>
</html>`;
}

export function sendHtml(res, html) {
  res.writeHead(200, htmlHeaders);
  res.end(html);
}

export function redirect(res, location) {
  res.writeHead(303, { location, "cache-control": "no-store" });
  res.end();
}

export function readForm(req) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on("data", (chunk) => {
      size += chunk.length;
      if (size > 100_000) {
        reject(new Error("Form is too large."));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on("end", () => resolve(new URLSearchParams(Buffer.concat(chunks).toString("utf8"))));
    req.on("error", reject);
  });
}

export function noticeHtml(saved, error) {
  if (error) return `<p class="error">${esc(error)}</p>`;
  const messages = {
    release: "Saved the release to the shared file.",
    song: "Saved the song to the shared file.",
    album: "Saved the album to the shared file.",
  };
  if (saved && messages[saved]) return `<p class="notice">${messages[saved]}</p>`;
  return "";
}
