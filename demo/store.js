/**
 * One freemusictools file shared by the two demo apps.
 * Writes go through apply(), so a missing or blank field does not clear a value.
 */

import { copyFileSync, mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { apply, load, save } from "../src/bridge.js";

const root = dirname(dirname(fileURLToPath(import.meta.url)));
export const examplePath = join(root, "examples", "north-platform.freemusictools.json");
export const sharedPath = join(root, "demo", "data", "north-platform.freemusictools.json");

const ISRC = /^[A-Z]{2}[A-Z0-9]{3}[0-9]{7}$/;

export function seedSharedFile(dest = sharedPath, source = examplePath) {
  mkdirSync(dirname(dest), { recursive: true });
  copyFileSync(source, dest);
  return dest;
}

/**
 * Fold a patch into the shared file and save it.
 * Loads the revision on disk first, so a newer save is not overwritten.
 * @param {string} filePath
 * @param {Record<string, unknown>} patch
 */
export function savePatch(filePath, patch) {
  const loaded = load(filePath);
  if (loaded.errors.length) {
    throw new Error(loaded.errors[0]);
  }
  const next = apply(loaded.doc, patch);
  return save(filePath, next, { loadedRevision: loaded.revision });
}

export function normalizeIsrc(value) {
  return String(value ?? "").toUpperCase().replace(/[\s-]+/g, "");
}

/**
 * Patch that adds one song, its work, and registration rows.
 * PRO is not set. Shares are left unsaid.
 * @param {Record<string, unknown>} doc
 * @param {{ releaseId: string, title: string, isrc: string }} input
 */
export function addSongPatch(doc, input) {
  const title = String(input.title ?? "").trim();
  if (!title) throw new Error("The song needs a title.");
  const isrc = normalizeIsrc(input.isrc);
  if (!ISRC.test(isrc)) throw new Error("ISRC must be 12 characters, like USXXX2600002.");

  const releaseId = String(input.releaseId ?? "");
  const releases = Array.isArray(doc.releases) ? doc.releases : [];
  if (!releases.some((row) => isPlain(row) && row.id === releaseId)) {
    throw new Error("That release is not in the file.");
  }
  const recordings = Array.isArray(doc.recordings) ? doc.recordings : [];
  if (recordings.some((row) => isPlain(row) && normalizeIsrc(row.isrc) === isrc)) {
    throw new Error("That ISRC is already on a recording.");
  }

  const person = (Array.isArray(doc.people) ? doc.people : []).find(isPlain);
  const workId = crypto.randomUUID();
  const recordingId = crypto.randomUUID();
  const updated = new Date().toISOString();
  /** @type {Record<string, unknown>} */
  const party = { person_id: person?.id, share: null };
  if (typeof person?.role === "string" && person.role.trim()) party.role = person.role.trim();

  return {
    works: [
      {
        id: workId,
        title,
        parties: person ? [party] : [],
      },
    ],
    recordings: [
      {
        id: recordingId,
        title,
        isrc,
        work_id: workId,
        release_id: releaseId,
        explicit: false,
        featuring: [],
        producers: [],
        master_owners: person ? [{ person_id: person.id, share: null }] : [],
        owned: "",
        is_sample: false,
      },
    ],
    registrations: [
      {
        id: crypto.randomUUID(),
        subject: "work",
        subject_id: workId,
        org: "pro",
        status: "missing",
        reason: "Added with the release. Not filed yet.",
        updated,
      },
      {
        id: crypto.randomUUID(),
        subject: "work",
        subject_id: workId,
        org: "mlc",
        status: "unknown",
        updated,
      },
      {
        id: crypto.randomUUID(),
        subject: "recording",
        subject_id: recordingId,
        org: "sx",
        status: "missing",
        updated,
      },
    ],
  };
}

export function releasePatch(fields) {
  return {
    releases: [
      {
        id: String(fields.id ?? ""),
        title: String(fields.title ?? ""),
        type: String(fields.type ?? ""),
        date: String(fields.date ?? ""),
        label: String(fields.label ?? ""),
        artist: String(fields.artist ?? ""),
        upc: String(fields.upc ?? ""),
      },
    ],
  };
}

export function albumPatch(fields) {
  const title = String(fields.title ?? "").trim();
  if (!title) throw new Error("The album needs a title.");
  /** @type {Record<string, string>} */
  const release = { id: crypto.randomUUID(), title, type: "album" };
  const date = String(fields.date ?? "").trim();
  if (date) release.date = date;
  return { releases: [release] };
}

function isPlain(value) {
  return !!value && typeof value === "object" && !Array.isArray(value);
}
