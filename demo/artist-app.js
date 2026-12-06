/**
 * Artist page, in the artist.json role.
 * Shows the public projection. Adding an album or ISRC writes the shared file.
 */

import { createServer } from "node:http";
import { load, project } from "../src/bridge.js";
import { esc, noticeHtml, page, readForm, redirect, sendHtml } from "./html.js";
import { addSongPatch, albumPatch, savePatch } from "./store.js";

const TYPE_LABELS = {
  single: "Single",
  ep: "EP",
  album: "Album",
  mixtape: "Mixtape",
  compilation: "Compilation",
  live: "Live",
  mix: "Mix",
};

export function renderArtist(loaded, options = {}) {
  const doc = isPlain(loaded?.doc) ? loaded.doc : {};
  const { artist } = project(doc);
  const identity = isPlain(artist.identity) ? artist.identity : {};
  const name = text(identity.name) || "Untitled artist";
  const location = isPlain(identity.location)
    ? ["city", "region", "country"].map((key) => text(identity.location[key])).filter(Boolean).join(", ")
    : "";
  const facts = [text(identity.type), location].filter(Boolean).join(" · ");
  const bio = isPlain(artist.bio) ? text(artist.bio.short) || text(artist.bio.long) : "";
  const genres = Array.isArray(artist.genres) ? artist.genres.filter((item) => typeof item === "string") : [];
  const releases = Array.isArray(artist.releases) ? artist.releases.filter(isPlain) : [];
  const catalogReleases = asRows(doc.releases);

  const cards = releases.map((release) => {
    const tracks = Array.isArray(release.tracks) ? release.tracks.filter(isPlain) : [];
    const songs = tracks.map((track) => {
      const bits = [track.isrc && `ISRC ${track.isrc}`, Number.isFinite(track.duration_sec) && formatSeconds(track.duration_sec)].filter(Boolean);
      return `<li data-isrc="${esc(text(track.isrc))}"><strong>${esc(text(track.title) || "Untitled song")}</strong>${bits.length ? ` <span class="meta">${esc(bits.join(" · "))}</span>` : ""}</li>`;
    }).join("");
    return `<article class="card" data-release="${esc(text(release.title))}" data-type="${esc(text(release.type))}">
      <div class="head">
        <h3>${esc(text(release.title) || "Untitled release")}</h3>
        <span class="badge">${esc(TYPE_LABELS[release.type] || text(release.type) || "Release")}</span>
      </div>
      <p class="meta">${esc([release.date, release.label && `Label ${release.label}`, release.upc && `UPC ${release.upc}`].filter(Boolean).join(" · "))}</p>
      ${songs ? `<ul>${songs}</ul>` : `<p class="hint">No songs on this release yet.</p>`}
    </article>`;
  }).join("");

  const releaseOptions = catalogReleases.map((release) => {
    return `<option value="${esc(release.id)}">${esc(text(release.title) || "Untitled release")}</option>`;
  }).join("");

  const body = `
    <p class="kicker">Artist page · artist.json role</p>
    <h1>${esc(name)}</h1>
    <p class="meta">${esc(text(doc.spec) || "freemusictools/0.1")}${Number.isInteger(doc.revision) ? ` · revision ${esc(String(doc.revision))}` : ""}</p>
    ${facts ? `<p>${esc(facts)}</p>` : ""}
    ${bio ? `<p>${esc(bio)}</p>` : ""}
    ${genres.length ? `<p class="meta">${esc(genres.join(", "))}</p>` : ""}
    <p class="hint">Public view of the shared file. Private fields stay off this page. Adding an album or an ISRC writes that same file.</p>
    ${options.peerUrl ? `<p class="hint">Song registration reads this same file: <a href="${esc(options.peerUrl)}">${esc(options.peerUrl)}</a></p>` : ""}
    ${noticeHtml(options.saved, options.error)}
    <h2>Releases</h2>
    ${cards || `<p>No releases in this file.</p>`}
    <article class="card">
      <h3>Add an album</h3>
      <form method="post" action="/albums">
        <div class="row">
          <label>Title <input name="title" required></label>
          <label>Date <input name="date" placeholder="2026-12-06"></label>
        </div>
        <button type="submit">Add album</button>
      </form>
    </article>
    <article class="card">
      <h3>Add an ISRC</h3>
      ${releaseOptions ? `<form method="post" action="/songs">
        <label>Release <select name="release_id">${releaseOptions}</select></label>
        <div class="row">
          <label>Song <input name="title" required></label>
          <label>ISRC <input name="isrc" required placeholder="USXXX2600002"></label>
        </div>
        <button type="submit">Add ISRC</button>
      </form>` : `<p class="hint">Add an album first.</p>`}
    </article>
  `;
  return page({ kind: "artist", title: `Artist page — ${name}`, body });
}

export function createArtistServer(filePath, options = {}) {
  const peerUrl = options.peerUrl ?? "";
  return createServer(async (req, res) => {
    const url = new URL(req.url ?? "/", "http://127.0.0.1");
    try {
      if (req.method === "GET" && url.pathname === "/") {
        sendHtml(res, renderArtist(load(filePath), {
          peerUrl,
          saved: url.searchParams.get("saved") || "",
          error: url.searchParams.get("error") || "",
        }));
        return;
      }
      if (req.method === "POST" && url.pathname === "/albums") {
        const fields = await readForm(req);
        savePatch(filePath, albumPatch({ title: fields.get("title"), date: fields.get("date") }));
        redirect(res, "/?saved=album");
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

function formatSeconds(seconds) {
  const total = Math.round(seconds);
  const minutes = Math.floor(total / 60);
  return `${minutes}:${String(total % 60).padStart(2, "0")}`;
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
