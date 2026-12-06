/**
 * Song registration app, in the RegKeeper role.
 * Edits releases and adds ISRCs on the shared file. PRO is shown as stored.
 */

import { createServer } from "node:http";
import { load } from "../src/bridge.js";
import { esc, noticeHtml, page, proHtml, readForm, redirect, sendHtml } from "./html.js";
import { addSongPatch, releasePatch, savePatch } from "./store.js";

const RELEASE_TYPES = ["single", "ep", "album", "mixtape", "compilation", "live", "mix"];
const TYPE_LABELS = {
  single: "Single",
  ep: "EP",
  album: "Album",
  mixtape: "Mixtape",
  compilation: "Compilation",
  live: "Live",
  mix: "Mix",
};
const ORG_ROWS = [
  { org: "pro", subject: "work", label: "Their PRO" },
  { org: "mlc", subject: "work", label: "The MLC" },
  { org: "sx", subject: "recording", label: "SoundExchange" },
];

export function renderRegistration(loaded, options = {}) {
  const doc = isPlain(loaded?.doc) ? loaded.doc : {};
  const artist = isPlain(doc.artist) && isPlain(doc.artist.identity) ? doc.artist.identity : {};
  const name = text(artist.name) || text(doc.profile?.you?.artist_name) || "Untitled artist";
  const songwriter = isPlain(doc.profile) && isPlain(doc.profile.songwriter) ? doc.profile.songwriter : {};
  const people = indexById(doc.people);
  const works = indexById(doc.works);
  const recordings = asRows(doc.recordings).filter((row) => row.is_sample !== true);
  const registrations = asRows(doc.registrations);
  const releases = asRows(doc.releases);

  const cards = releases.map((release) => {
    const songs = recordings.filter((row) => row.release_id === release.id);
    return `<article class="card">
      <div class="head">
        <h3>${esc(text(release.title) || "Untitled release")}</h3>
        <span class="badge">${esc(TYPE_LABELS[release.type] || text(release.type) || "Release")}</span>
      </div>
      <p class="meta">${esc([release.date, release.label && `Label ${release.label}`, release.upc && `UPC ${release.upc}`].filter(Boolean).join(" · "))}</p>
      ${songs.length ? songs.map((recording) => songHtml(recording, works.get(recording.work_id), people, registrations)).join("") : `<p class="hint">No songs on this release yet.</p>`}
      ${editForm(release)}
      ${songForm(release.id)}
    </article>`;
  }).join("");

  const body = `
    <p class="kicker">Song registration · RegKeeper role</p>
    <h1>${esc(name)}</h1>
    <p class="meta">${esc(text(doc.spec) || "freemusictools/0.1")}${Number.isInteger(doc.revision) ? ` · revision ${esc(String(doc.revision))}` : ""}</p>
    <dl>
      <dt>PRO</dt>
      <dd>${proHtml(songwriter.writer_pro)}</dd>
    </dl>
    <p class="hint">A blank box leaves the current value. PRO stays blank unless the file already names one. Saving writes the shared file.</p>
    ${options.peerUrl ? `<p class="hint">The artist page reads this same file: <a href="${esc(options.peerUrl)}">${esc(options.peerUrl)}</a></p>` : ""}
    ${noticeHtml(options.saved, options.error)}
    <h2>Releases</h2>
    ${cards || `<p>No releases in this file.</p>`}
  `;
  return page({ kind: "registration", title: `Song registration — ${name}`, body });
}

export function createRegistrationServer(filePath, options = {}) {
  const peerUrl = options.peerUrl ?? "";
  return createServer(async (req, res) => {
    const url = new URL(req.url ?? "/", "http://127.0.0.1");
    try {
      if (req.method === "GET" && url.pathname === "/") {
        sendHtml(res, renderRegistration(load(filePath), {
          peerUrl,
          saved: url.searchParams.get("saved") || "",
          error: url.searchParams.get("error") || "",
        }));
        return;
      }
      if (req.method === "POST" && url.pathname === "/releases") {
        const fields = await readForm(req);
        const id = fields.get("id") ?? "";
        const loaded = load(filePath);
        const exists = asRows(loaded.doc?.releases).some((row) => row.id === id);
        if (!exists) {
          redirect(res, `/?error=${encodeURIComponent("That release is not in the file.")}`);
          return;
        }
        savePatch(filePath, releasePatch({
          id,
          title: fields.get("title"),
          type: fields.get("type"),
          date: fields.get("date"),
          label: fields.get("label"),
          artist: fields.get("artist"),
          upc: fields.get("upc"),
        }));
        redirect(res, "/?saved=release");
        return;
      }
      if (req.method === "POST" && url.pathname === "/songs") {
        const fields = await readForm(req);
        const loaded = load(filePath);
        const patch = addSongPatch(loaded.doc, {
          releaseId: fields.get("release_id") ?? "",
          title: fields.get("title") ?? "",
          isrc: fields.get("isrc") ?? "",
        });
        savePatch(filePath, patch);
        redirect(res, "/?saved=song");
        return;
      }
      res.writeHead(404, { "content-type": "text/plain; charset=utf-8" });
      res.end("Not found");
    } catch (error) {
      const message = error instanceof Error ? error.message : "Could not save.";
      if (req.method === "POST") {
        redirect(res, `/?error=${encodeURIComponent(message)}`);
        return;
      }
      res.writeHead(500, { "content-type": "text/plain; charset=utf-8" });
      res.end("Could not load the shared file.");
    }
  });
}

function songHtml(recording, work, people, registrations) {
  const bits = [recording.isrc && `ISRC ${recording.isrc}`, formatDuration(recording.duration_ms)].filter(Boolean);
  return `<section class="song">
    <h3>${esc(text(recording.title) || "Untitled song")}</h3>
    ${bits.length ? `<p class="meta">${esc(bits.join(" · "))}</p>` : ""}
    ${partyTable("Composition", work?.parties, people, "composition")}
    ${partyTable("Master", recording.master_owners, people, "master")}
    <h2 style="font-size:0.95rem">Registration</h2>
    <dl>
      ${ORG_ROWS.map((item) => registrationHtml(item, registrations, text(work?.id), text(recording.id))).join("\n")}
    </dl>
  </section>`;
}

function partyTable(caption, parties, people, pie) {
  const rows = asRows(parties).map((party) => {
    const person = people.get(party.person_id);
    const share = shareValue(party.share);
    return `<tr>
      <td>${esc(text(person?.credit_name) || "Unknown person")}</td>
      <td>${esc(text(party.role).replaceAll("_", " "))}</td>
      <td data-pie="${esc(pie)}" data-share="${share.said ? esc(String(share.amount)) : "not-said"}">${esc(share.text)}</td>
      <td>${proHtml(person?.pro)}</td>
    </tr>`;
  });
  if (!rows.length) return `<p class="hint">${esc(caption)}: none listed.</p>`;
  return `<table>
    <caption>${esc(caption)}</caption>
    <thead><tr><th>Name</th><th>Role</th><th>Share</th><th>PRO</th></tr></thead>
    <tbody>${rows.join("")}</tbody>
  </table>`;
}

function registrationHtml(item, registrations, workId, recordingId) {
  const subjectId = item.subject === "work" ? workId : recordingId;
  const found = registrations.find(
    (row) => row.org === item.org && row.subject === item.subject && row.subject_id === subjectId,
  );
  const status = found ? text(found.status) : "Not in the file";
  const reason = found && text(found.reason) ? `<span class="hint"> ${esc(text(found.reason))}</span>` : "";
  return `<dt>${esc(item.label)}</dt><dd data-org="${esc(item.org)}" data-status="${esc(found ? text(found.status) : "absent")}">${esc(status)}${reason}</dd>`;
}

function editForm(release) {
  const options = RELEASE_TYPES.map((type) => {
    const selected = type === release.type ? " selected" : "";
    return `<option value="${esc(type)}"${selected}>${esc(TYPE_LABELS[type])}</option>`;
  }).join("");
  return `<form method="post" action="/releases">
    <input type="hidden" name="id" value="${esc(release.id)}">
    <div class="row">
      <label>Title <input name="title" value="${esc(text(release.title))}"></label>
      <label>Type <select name="type">${options}</select></label>
    </div>
    <div class="row">
      <label>Date <input name="date" value="${esc(text(release.date))}"></label>
      <label>Label <input name="label" value="${esc(text(release.label))}"></label>
    </div>
    <div class="row">
      <label>Artist <input name="artist" value="${esc(text(release.artist))}"></label>
      <label>UPC <input name="upc" value="${esc(text(release.upc))}"></label>
    </div>
    <button type="submit">Save release</button>
  </form>`;
}

function songForm(releaseId) {
  return `<form method="post" action="/songs">
    <input type="hidden" name="release_id" value="${esc(releaseId)}">
    <div class="row">
      <label>New song <input name="title" required></label>
      <label>ISRC <input name="isrc" required placeholder="USXXX2600002"></label>
    </div>
    <button type="submit">Add ISRC</button>
  </form>`;
}

function shareValue(share) {
  if (typeof share === "number" && Number.isFinite(share)) return { said: true, amount: share, text: `${share}%` };
  return { said: false, amount: null, text: "Not said" };
}

function formatDuration(ms) {
  if (!Number.isFinite(ms) || ms <= 0) return "";
  const total = Math.round(ms / 1000);
  const minutes = Math.floor(total / 60);
  return `${minutes}:${String(total % 60).padStart(2, "0")}`;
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
