/**
 * Local HTML view of one freemusictools/0.1 file.
 * Reads the document already loaded by the library. Does not write or upload it.
 * A blank PRO is left blank. No society name is filled in.
 */

import { project, shareFlags } from "../src/bridge.js";

const RELEASE_TYPES = {
  single: "Single",
  ep: "EP",
  album: "Album",
  mixtape: "Mixtape",
  compilation: "Compilation",
  live: "Live",
  mix: "Mix",
};

const ARTIST_TYPES = {
  solo: "Solo",
  group: "Group",
  collective: "Collective",
  producer: "Producer",
  dj: "DJ",
};

const ORG_ROWS = [
  { org: "pro", subject: "work", label: "Their PRO" },
  { org: "mlc", subject: "work", label: "The MLC" },
  { org: "sx", subject: "recording", label: "SoundExchange" },
];

const EXTRA_ORGS = {
  local: "Local",
  dist: "Distributor",
  splits: "Splits",
};

/**
 * @param {{ doc?: unknown, errors?: string[] }} loaded
 */
export function renderCatalog(loaded) {
  const doc = isPlain(loaded?.doc) ? loaded.doc : {};
  const errors = Array.isArray(loaded?.errors) ? loaded.errors : [];
  const view = catalogView(doc);
  return page(view, errors);
}

function catalogView(doc) {
  const projected = project(doc);
  const pies = shareFlags(doc);
  const artist = isPlain(projected.artist) ? projected.artist : {};
  const identity = isPlain(artist.identity) ? artist.identity : {};
  const people = indexById(doc.people);
  const works = indexById(doc.works);
  const recordings = asRows(doc.recordings).filter((row) => row.is_sample !== true);
  const registrations = asRows(doc.registrations);

  const releases = asRows(doc.releases).map((release) => {
    const songs = recordings
      .filter((row) => row.release_id === release.id)
      .map((recording) => songView(recording, works.get(recording.work_id), people, registrations, pies));
    return {
      title: text(release.title) || "Untitled release",
      type: RELEASE_TYPES[release.type] || text(release.type),
      date: text(release.date),
      label: text(release.label),
      artist: text(release.artist),
      upc: text(release.upc),
      songs,
    };
  });

  const placed = new Set(releases.flatMap((release) => release.songs.map((song) => song.id)));
  const loose = recordings
    .filter((row) => !placed.has(row.id))
    .map((recording) => songView(recording, works.get(recording.work_id), people, registrations, pies));

  const songwriter = isPlain(doc.profile) && isPlain(doc.profile.songwriter) ? doc.profile.songwriter : {};

  return {
    spec: text(doc.spec) || "freemusictools/0.1",
    revision: Number.isInteger(doc.revision) ? String(doc.revision) : "",
    name: text(identity.name) || "Untitled artist",
    type: ARTIST_TYPES[identity.type] || text(identity.type),
    location: locationLine(identity.location),
    bio: bioLine(artist.bio),
    genres: Array.isArray(artist.genres) ? artist.genres.filter((item) => typeof item === "string" && item.trim()) : [],
    pro: proValue(songwriter.writer_pro),
    releases,
    loose,
    upcNotes: (projected.flags || []).filter((flag) => flag && flag.code === "upc_not_public"),
  };
}

function songView(recording, work, people, registrations, pies) {
  const workId = text(work?.id);
  const recordingId = text(recording.id);
  return {
    id: recordingId,
    title: text(recording.title) || "Untitled song",
    workTitle: text(work?.title),
    isrc: text(recording.isrc),
    duration: formatDuration(recording.duration_ms),
    composition: partiesView(work?.parties, people, "composition"),
    master: partiesView(recording.master_owners, people, "master"),
    compositionOver: pies.find((flag) => flag.pie === "composition" && flag.id === workId) || null,
    masterOver: pies.find((flag) => flag.pie === "master" && flag.id === recordingId) || null,
    registrations: registrationRows(registrations, workId, recordingId),
  };
}

function partiesView(parties, people, pie) {
  return asRows(parties).map((party) => {
    const person = people.get(party.person_id);
    return {
      pie,
      name: text(person?.credit_name) || "Unknown person",
      legalName: text(person?.legal_name),
      role: labelRole(party.role),
      share: shareValue(party.share),
      pro: proValue(person?.pro),
    };
  });
}

function registrationRows(registrations, workId, recordingId) {
  const rows = ORG_ROWS.map((item) => {
    const subjectId = item.subject === "work" ? workId : recordingId;
    const found = registrations.find(
      (row) => row.org === item.org && row.subject === item.subject && row.subject_id === subjectId,
    );
    return registrationView(item.org, item.label, found);
  });

  const used = new Set(ORG_ROWS.map((item) => item.org));
  for (const row of registrations) {
    if (used.has(row.org)) continue;
    const onWork = row.subject === "work" && row.subject_id === workId;
    const onRecording = row.subject === "recording" && row.subject_id === recordingId;
    if (!onWork && !onRecording) continue;
    rows.push(registrationView(text(row.org), EXTRA_ORGS[row.org] || text(row.org), row));
  }
  return rows;
}

function registrationView(org, label, found) {
  return {
    org,
    label,
    status: found ? text(found.status) : "",
    reason: found ? text(found.reason) : "",
    present: Boolean(found),
  };
}

function page(view, errors) {
  const genreLine = view.genres.length ? view.genres.join(", ") : "";
  const facts = [view.type, view.location].filter(Boolean).join(" · ");
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="referrer" content="no-referrer">
<title>${esc(view.name)} — ${esc(view.spec)}</title>
<style>
  :root {
    color-scheme: light;
    --ink: #1c1916;
    --muted: #5e574e;
    --line: #e3dcd2;
    --paper: #f7f4ef;
    --card: #fffcf8;
    --green: #1f4d3a;
    --blank: #6f675e;
  }
  * { box-sizing: border-box; }
  body {
    margin: 0;
    font-family: ui-sans-serif, system-ui, sans-serif;
    color: var(--ink);
    background: var(--paper);
    line-height: 1.45;
  }
  main { max-width: 46rem; margin: 0 auto; padding: 2rem 1.25rem 3rem; }
  header.top { margin-bottom: 1.5rem; }
  .kicker, .meta, .note, caption, th { color: var(--muted); }
  .kicker { margin: 0 0 0.35rem; font-size: 0.82rem; letter-spacing: 0.04em; text-transform: uppercase; }
  h1 { margin: 0; font-size: 2rem; line-height: 1.15; }
  h2 { margin: 2rem 0 0.75rem; font-size: 1.15rem; }
  h3 { margin: 0; font-size: 1.2rem; }
  h4 { margin: 0; font-size: 1.02rem; }
  h5.subhead { margin: 0.9rem 0 0.2rem; font-size: 0.95rem; font-weight: 650; }
  p { margin: 0.35rem 0; }
  .note { font-size: 0.92rem; }
  .card, .song {
    background: var(--card);
    border: 1px solid var(--line);
    border-radius: 12px;
  }
  .card { padding: 1rem 1.1rem 1.15rem; margin-top: 0.9rem; }
  .song { padding: 0.9rem 1rem; margin-top: 0.75rem; }
  .release-head, .song-head { display: flex; justify-content: space-between; gap: 0.75rem; align-items: baseline; }
  .badge {
    flex: none;
    border: 1px solid var(--green);
    color: var(--green);
    border-radius: 999px;
    padding: 0.05rem 0.55rem;
    font-size: 0.78rem;
  }
  dl { display: grid; grid-template-columns: 9.5rem 1fr; gap: 0.35rem 0.75rem; margin: 0.8rem 0 0; }
  dt { color: var(--muted); }
  dd { margin: 0; }
  table { width: 100%; border-collapse: collapse; margin-top: 0.35rem; font-size: 0.95rem; }
  th, td { text-align: left; padding: 0.35rem 0.4rem 0.35rem 0; border-bottom: 1px solid var(--line); vertical-align: top; }
  th { font-size: 0.75rem; font-weight: 600; letter-spacing: 0.03em; text-transform: uppercase; }
  caption { caption-side: top; text-align: left; font-size: 0.82rem; font-weight: 650; padding-bottom: 0.15rem; }
  .blank {
    display: inline-block;
    min-width: 4.2rem;
    padding: 0.02rem 0.4rem;
    border: 1px dashed #b7aea3;
    border-radius: 6px;
    color: var(--blank);
    font-style: italic;
  }
  .status { font-variant: all-small-caps; letter-spacing: 0.04em; }
  .reason { display: block; color: var(--muted); font-size: 0.88rem; }
  .warn { color: #8a3d12; }
  .errors { border: 1px solid #e3b4a8; background: #fff6f3; padding: 0.8rem 1rem; border-radius: 10px; }
  .errors ul { margin: 0.4rem 0 0; padding-left: 1.1rem; }
  footer { margin-top: 2rem; color: var(--muted); font-size: 0.85rem; }
  @media (max-width: 640px) {
    thead {
      position: absolute;
      width: 1px;
      height: 1px;
      padding: 0;
      margin: -1px;
      overflow: hidden;
      clip: rect(0, 0, 0, 0);
      white-space: nowrap;
      border: 0;
    }
    table, tbody, tr, td { display: block; width: 100%; }
    tr { padding: 0.35rem 0 0.55rem; }
    td { border-bottom: 0; padding: 0.12rem 0; }
    td::before {
      content: attr(data-label);
      display: inline-block;
      min-width: 5.6rem;
      margin-right: 0.35rem;
      color: var(--muted);
      font-size: 0.72rem;
      font-weight: 650;
      letter-spacing: 0.03em;
      text-transform: uppercase;
    }
  }
</style>
</head>
<body>
<main>
  <header class="top">
    <p class="kicker">${esc(view.spec)}${view.revision ? ` · revision ${esc(view.revision)}` : ""}</p>
    <h1>${esc(view.name)}</h1>
    ${facts ? `<p class="meta">${esc(facts)}</p>` : ""}
    ${view.bio ? `<p>${esc(view.bio)}</p>` : ""}
    ${genreLine ? `<p class="meta">${esc(genreLine)}</p>` : ""}
    <dl>
      <dt>PRO</dt>
      <dd>${proHtml(view.pro)}</dd>
    </dl>
    <p class="note">Local page. Loaded with this repo's library from the fictional example. Nothing here is uploaded.</p>
  </header>
  ${errors.length ? errorBlock(errors) : `<p class="note">Schema check passed.</p>`}
  ${view.upcNotes.map((flag) => `<p class="warn">Release ${esc(flag.release_id)} has a 14-digit UPC. It stays out of the public page.</p>`).join("")}
  <h2>Releases</h2>
  ${view.releases.length ? view.releases.map(releaseHtml).join("") : `<p>No releases in this file.</p>`}
  ${view.loose.length ? `<h2>Songs not on a release</h2>${view.loose.map(songHtml).join("")}` : ""}
  <footer>examples/north-platform.freemusictools.json</footer>
</main>
</body>
</html>
`;
}

function releaseHtml(release) {
  const bits = [
    release.date,
    release.label && `Label ${release.label}`,
    release.artist && `Artist ${release.artist}`,
    release.upc && `UPC ${release.upc}`,
  ]
    .filter(Boolean)
    .join(" · ");
  return `<article class="card">
  <div class="release-head">
    <h3>${esc(release.title)}</h3>
    ${release.type ? `<span class="badge">${esc(release.type)}</span>` : ""}
  </div>
  ${bits ? `<p class="meta">${esc(bits)}</p>` : ""}
  ${release.songs.length ? release.songs.map(songHtml).join("") : `<p>No songs on this release.</p>`}
</article>`;
}

function songHtml(song) {
  const bits = [song.isrc && `ISRC ${song.isrc}`, song.duration].filter(Boolean).join(" · ");
  const workLine = song.workTitle && song.workTitle !== song.title ? `<p class="meta">Work: ${esc(song.workTitle)}</p>` : "";
  return `<section class="song">
  <div class="song-head"><h4>${esc(song.title)}</h4></div>
  ${bits ? `<p class="meta">${esc(bits)}</p>` : ""}
  ${workLine}
  <h5 class="subhead">People and shares</h5>
  ${partyTable("Composition", song.composition, song.compositionOver)}
  ${partyTable("Master", song.master, song.masterOver)}
  <h5 class="subhead">Registration</h5>
  <dl>
    ${song.registrations.map(registrationHtml).join("\n    ")}
  </dl>
</section>`;
}

function partyTable(caption, parties, over) {
  const warning = over ? `<p class="warn">These shares add up to ${esc(String(over.sum))}. They are not rescaled.</p>` : "";
  if (!parties.length) return `<p class="meta">${esc(caption)}: none listed.</p>`;
  const rows = parties
    .map((party) => `<tr>
      <td data-label="Name">${esc(party.name)}</td>
      <td data-label="Legal name">${party.legalName ? esc(party.legalName) : ""}</td>
      <td data-label="Role">${party.role ? esc(party.role) : ""}</td>
      <td data-label="Share" data-pie="${esc(party.pie)}" data-share="${party.share.said ? esc(String(party.share.amount)) : "not-said"}">${esc(party.share.text)}</td>
      <td data-label="PRO">${proHtml(party.pro)}</td>
    </tr>`)
    .join("");
  return `<table>
  <caption>${esc(caption)}</caption>
  <thead><tr><th>Name</th><th>Legal name</th><th>Role</th><th>Share</th><th>PRO</th></tr></thead>
  <tbody>${rows}</tbody>
</table>${warning}`;
}

function registrationHtml(row) {
  const status = row.present ? row.status : "Not in the file";
  const reason = row.reason ? `<span class="reason">${esc(row.reason)}</span>` : "";
  return `<dt>${esc(row.label)}</dt><dd data-org="${esc(row.org)}" data-status="${esc(row.present ? row.status : "absent")}"><span class="status">${esc(status)}</span>${reason}</dd>`;
}

function proHtml(pro) {
  if (pro.blank) return `<span class="blank" data-pro="blank">Blank</span>`;
  return `<span data-pro="set">${esc(pro.text)}</span>`;
}

function errorBlock(errors) {
  return `<div class="errors"><p>This file does not match the schema.</p><ul>${errors.map((error) => `<li>${esc(error)}</li>`).join("")}</ul></div>`;
}

function proValue(value) {
  if (typeof value !== "string" || value.trim() === "") return { blank: true, text: "" };
  return { blank: false, text: value.trim() };
}

function shareValue(share) {
  if (typeof share === "number" && Number.isFinite(share)) {
    return { said: true, amount: share, text: `${share}%` };
  }
  return { said: false, amount: null, text: "Not said" };
}

function formatDuration(ms) {
  if (!Number.isFinite(ms) || ms <= 0) return "";
  const total = Math.round(ms / 1000);
  const minutes = Math.floor(total / 60);
  const seconds = total % 60;
  return `${minutes}:${String(seconds).padStart(2, "0")}`;
}

function labelRole(role) {
  const value = text(role);
  return value ? value.replaceAll("_", " ") : "";
}

function locationLine(location) {
  if (!isPlain(location)) return "";
  return ["city", "region", "country"]
    .map((key) => text(location[key]))
    .filter(Boolean)
    .join(", ");
}

function bioLine(bio) {
  if (!isPlain(bio)) return "";
  return text(bio.short) || text(bio.long);
}

function indexById(rows) {
  const map = new Map();
  for (const row of asRows(rows)) {
    if (typeof row.id === "string" && row.id) map.set(row.id, row);
  }
  return map;
}

function asRows(value) {
  return Array.isArray(value) ? value.filter(isPlain) : [];
}

function text(value) {
  return typeof value === "string" ? value.trim() : "";
}

function isPlain(value) {
  return !!value && typeof value === "object" && !Array.isArray(value);
}

function esc(value) {
  return String(value ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}
