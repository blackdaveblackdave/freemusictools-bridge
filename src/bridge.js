/**
 * freemusictools/0.1 file library.
 *
 * The file on disk is the whole document. This module does not upload it.
 * A save keeps every key it does not understand, bumps revision by one, and
 * refuses when the file on disk is a newer revision or a different file_id.
 * Folding a partial source in goes through apply(): a missing or blank field
 * does not clear a value; null does. project() builds a public artist.json
 * and leaves private fields out.
 */

import { existsSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import Ajv from "ajv/dist/2020.js";
import addFormats from "ajv-formats";

const root = dirname(dirname(fileURLToPath(import.meta.url)));
const schemaPath = join(root, "schema", "freemusictools.schema.json");
const schema = JSON.parse(readFileSync(schemaPath, "utf8"));

const ajv = new Ajv({ allErrors: true, strict: false });
addFormats(ajv);
const validateSchema = ajv.compile(schema);

const SECRET_KEYS = new Set(["spotify_client_secret", "spotify_client_id"]);
const PROTECTED_STATUS = new Set(["registered", "submitted"]);
const WEAKER_STATUS = new Set(["unknown", "missing"]);
const ARTIST_ID_KEYS = [
  "isni",
  "musicbrainz",
  "spotify",
  "apple_music",
  "discogs",
  "wikidata",
  "youtube_channel",
];
const TERM_KEYS = ["sync", "features", "remixes", "samples", "bookings"];
const TERM_VALUES = new Set(["open", "ask", "closed"]);
const CONTACT_KEYS = ["booking", "management", "press", "label", "general"];

export class BridgeError extends Error {
  /**
   * @param {string} message
   * @param {"validation" | "stale_revision" | "file_id"} code
   * @param {unknown} [details]
   */
  constructor(message, code, details) {
    super(message);
    this.name = "BridgeError";
    this.code = code;
    this.details = details;
  }
}

/** @param {unknown} doc */
export function validate(doc) {
  const ok = validateSchema(doc);
  if (ok) return [];
  return (validateSchema.errors ?? []).map((error) => {
    const where = error.instancePath || "/";
    return `${where} ${error.message ?? "is invalid"}`;
  });
}

/**
 * Read a bridge file. Unknown keys stay on the object.
 * Invalid documents still come back; check `errors`.
 * @param {string} path
 */
export function load(path) {
  const text = readFileSync(path, "utf8").replace(/^\uFEFF/, "");
  const doc = JSON.parse(text);
  const revision = Number.isInteger(doc?.revision) ? doc.revision : undefined;
  return {
    doc,
    revision,
    fileId: typeof doc?.file_id === "string" ? doc.file_id : undefined,
    errors: validate(doc),
  };
}

/**
 * Write the whole document.
 * `loadedRevision` is the revision this copy was loaded at. When the file on
 * disk is higher, the write is refused and the disk file is left as it was.
 * @param {string} path
 * @param {Record<string, unknown>} doc
 * @param {{ loadedRevision?: number, now?: Date | string }} [options]
 */
export function save(path, doc, options = {}) {
  const next = stripSamples(stripSecrets(structuredClone(doc)));
  const errors = validate(next);
  if (errors.length) {
    throw new BridgeError(
      `Refusing to save an invalid freemusictools file: ${errors[0]}`,
      "validation",
      errors,
    );
  }

  const believed = Number.isInteger(options.loadedRevision)
    ? options.loadedRevision
    : next.revision;

  if (existsSync(path)) {
    const disk = JSON.parse(readFileSync(path, "utf8").replace(/^\uFEFF/, ""));
    if (
      typeof disk?.file_id === "string" &&
      typeof next.file_id === "string" &&
      disk.file_id !== next.file_id
    ) {
      throw new BridgeError(
        `Refusing to save over a different file_id (${disk.file_id}).`,
        "file_id",
      );
    }
    if (
      Number.isInteger(disk?.revision) &&
      Number.isInteger(believed) &&
      disk.revision > believed
    ) {
      throw new BridgeError(
        `Refusing to save: disk revision ${disk.revision} is newer than loaded revision ${believed}.`,
        "stale_revision",
        { diskRevision: disk.revision, loadedRevision: believed },
      );
    }
  }

  const base = Number.isInteger(believed) ? believed : 0;
  next.revision = base + 1;
  next.updated = toDateTime(options.now ?? new Date());

  const tmp = `${path}.${process.pid}.tmp`;
  writeFileSync(tmp, `${JSON.stringify(next, null, 2)}\n`);
  renameSync(tmp, path);
  return next;
}

/**
 * Fold `patch` into `base`.
 * A key left out of `patch` stays. A blank string does not replace a value.
 * `null` clears. `registered` and `submitted` are not replaced by `unknown`
 * or `missing` unless `confirmStatus` is set. Inputs are not mutated.
 * @param {unknown} base
 * @param {unknown} patch
 * @param {{ confirmStatus?: boolean }} [options]
 */
export function apply(base, patch, options = {}) {
  return merge(base, patch, options);
}

/**
 * Public artist.json 0.1 view. Private profile fields, shares, IPI, and
 * registration rows are not copied. A 14-digit UPC is flagged and omitted.
 * @param {Record<string, unknown>} doc
 */
export function project(doc) {
  const flags = [];
  const artist = isPlain(doc.artist) ? doc.artist : {};
  const identity = projectIdentity(artist.identity, doc);
  /** @type {Record<string, unknown>} */
  const out = {
    spec: "artist.json/0.1",
    updated: dateOnly(doc.updated) || dateOnly(artist.updated) || dateOnly(new Date()),
    identity,
  };

  if (typeof artist.lang === "string" && artist.lang.trim()) out.lang = artist.lang.trim();

  const ids = projectIds(artist.ids, doc);
  if (ids) out.ids = ids;

  const bio = projectBio(artist.bio, doc);
  if (bio) out.bio = bio;

  const genres = projectGenres(artist.genres);
  if (genres) out.genres = genres;

  const images = projectImages(artist.images);
  if (images) out.images = images;

  const links = projectLinks(artist.links);
  if (links) out.links = links;

  const contact = projectContact(artist.contact);
  if (contact) out.contact = contact;

  const terms = projectTerms(artist.terms);
  if (terms) out.terms = terms;

  if (isPlain(artist.now)) {
    const now = {};
    if (typeof artist.now.headline === "string") now.headline = artist.now.headline;
    if (typeof artist.now.url === "string") now.url = artist.now.url;
    if (Object.keys(now).length) out.now = now;
  }

  const releases = projectReleases(doc, flags);
  if (releases.length) out.releases = releases;

  const extra = projectPublishFlags(doc);
  if (extra) out["x-fmt"] = extra;

  return { artist: stripEmpty(out), flags };
}

/**
 * Composition and master pies that add up past 100. Values are not rescaled.
 * A null share is "not said" and is left out of the sum.
 * @param {Record<string, unknown>} doc
 */
export function shareFlags(doc) {
  /** @type {{ code: string, id: string, pie: string, sum: number }[]} */
  const flags = [];
  for (const work of asArray(doc.works)) {
    const sum = shareSum(work.parties);
    if (sum != null && sum > 100) {
      flags.push({ code: "share_over_100", id: String(work.id ?? ""), pie: "composition", sum });
    }
  }
  for (const recording of asArray(doc.recordings)) {
    const sum = shareSum(recording.master_owners);
    if (sum != null && sum > 100) {
      flags.push({ code: "share_over_100", id: String(recording.id ?? ""), pie: "master", sum });
    }
  }
  return flags;
}

function merge(base, patch, options) {
  if (patch === undefined) return clone(base);
  if (patch === null) return undefined;
  if (isBlank(patch)) return hasValue(base) ? clone(base) : patch;

  if (Array.isArray(patch)) {
    if (
      patch.length > 0 &&
      patch.every((item) => isPlain(item) && typeof item.id === "string" && item.id)
    ) {
      return mergeById(base, patch, options);
    }
    return structuredClone(patch);
  }

  if (isPlain(patch)) {
    const out = isPlain(base) ? structuredClone(base) : {};
    for (const [key, value] of Object.entries(patch)) {
      if (value === undefined) continue;
      if (value === null) {
        delete out[key];
        continue;
      }
      if (key === "status" && !options.confirmStatus && isStatusDowngrade(out.status, value)) {
        continue;
      }
      if (isBlank(value) && hasValue(out[key])) continue;
      const next = merge(out[key], value, options);
      if (next === undefined) delete out[key];
      else out[key] = next;
    }
    return out;
  }

  return patch;
}

function mergeById(base, patch, options) {
  const out = Array.isArray(base) ? structuredClone(base) : [];
  for (const item of patch) {
    const index = out.findIndex((row) => isPlain(row) && row.id === item.id);
    if (index === -1) {
      const created = merge(undefined, item, options);
      if (created !== undefined) out.push(created);
    } else {
      out[index] = merge(out[index], item, options);
    }
  }
  return out;
}

function isStatusDowngrade(current, incoming) {
  return PROTECTED_STATUS.has(current) && WEAKER_STATUS.has(incoming);
}

function stripSecrets(value) {
  if (Array.isArray(value)) return value.map(stripSecrets);
  if (!isPlain(value)) return value;
  /** @type {Record<string, unknown>} */
  const out = {};
  for (const [key, child] of Object.entries(value)) {
    if (SECRET_KEYS.has(key)) continue;
    out[key] = stripSecrets(child);
  }
  return out;
}

function stripSamples(doc) {
  if (!Array.isArray(doc.recordings)) return doc;
  doc.recordings = doc.recordings.filter((row) => !isPlain(row) || row.is_sample !== true);
  return doc;
}

function projectIdentity(raw, doc) {
  const source = isPlain(raw) ? raw : {};
  const name =
    typeof source.name === "string" && source.name.trim()
      ? source.name.trim()
      : text(doc.profile, "you", "artist_name");
  /** @type {Record<string, unknown>} */
  const identity = { name: name || "" };
  if (Array.isArray(source.aliases)) {
    const aliases = source.aliases.filter((item) => typeof item === "string" && item.trim());
    if (aliases.length) identity.aliases = aliases;
  }
  if (typeof source.type === "string") identity.type = source.type;
  if (isPlain(source.location)) {
    const location = {};
    for (const key of ["city", "region", "country"]) {
      if (typeof source.location[key] === "string" && source.location[key].trim()) {
        location[key] = source.location[key].trim();
      }
    }
    if (Object.keys(location).length) identity.location = location;
  }
  if (Number.isInteger(source.active_since)) identity.active_since = source.active_since;
  if (Array.isArray(source.members)) {
    const members = source.members
      .filter((member) => isPlain(member) && typeof member.name === "string" && member.name.trim())
      .map((member) => {
        const row = { name: member.name.trim() };
        if (typeof member.role === "string" && member.role.trim()) row.role = member.role.trim();
        return row;
      });
    if (members.length) identity.members = members;
  }
  return identity;
}

function projectIds(raw, doc) {
  const source = isPlain(raw) ? raw : {};
  /** @type {Record<string, string>} */
  const ids = {};
  for (const key of ARTIST_ID_KEYS) {
    if (typeof source[key] === "string" && source[key].trim()) ids[key] = source[key].trim();
  }
  if (!ids.youtube_channel && typeof source.youtube === "string" && source.youtube.trim()) {
    ids.youtube_channel = source.youtube.trim();
  }
  if (!ids.spotify) {
    const first = firstSpotifyId(doc);
    if (first) ids.spotify = first;
  }
  return Object.keys(ids).length ? ids : undefined;
}

function firstSpotifyId(doc) {
  const raw = isPlain(doc.profile) && isPlain(doc.profile.you) ? doc.profile.you.spotify_artist_ids : undefined;
  const list = Array.isArray(raw)
    ? raw
    : typeof raw === "string"
      ? raw.split(/[\s,]+/)
      : [];
  for (const item of list) {
    const id = spotifyId(item);
    if (id) return id;
  }
  return undefined;
}

function spotifyId(value) {
  const textValue = String(value ?? "").trim();
  const match = textValue.match(/artist\/([A-Za-z0-9]+)/);
  if (match) return match[1];
  return /^[A-Za-z0-9]+$/.test(textValue) ? textValue : undefined;
}

function projectBio(raw, doc) {
  const source = isPlain(raw) ? raw : {};
  /** @type {Record<string, string>} */
  const bio = {};
  if (typeof source.short === "string" && source.short.trim()) bio.short = source.short.trim();
  else {
    const fallback = text(doc.profile, "public", "bio_short");
    if (fallback) bio.short = fallback;
  }
  if (typeof source.long === "string" && source.long.trim()) bio.long = source.long.trim();
  return Object.keys(bio).length ? bio : undefined;
}

function projectGenres(raw) {
  if (!Array.isArray(raw)) return undefined;
  const genres = raw
    .filter((item) => typeof item === "string" && item.trim())
    .map((item) => item.trim().toLowerCase());
  return genres.length ? genres : undefined;
}

function projectImages(raw) {
  if (!isPlain(raw)) return undefined;
  /** @type {Record<string, unknown>} */
  const images = {};
  if (typeof raw.avatar === "string" && raw.avatar.trim()) images.avatar = raw.avatar.trim();
  if (Array.isArray(raw.press)) {
    const press = raw.press
      .map((item) => {
        if (typeof item === "string" && item.trim()) return { url: item.trim() };
        if (isPlain(item) && typeof item.url === "string" && item.url.trim()) {
          const row = { url: item.url.trim() };
          if (typeof item.credit === "string" && item.credit.trim()) row.credit = item.credit.trim();
          if (typeof item.alt === "string" && item.alt.trim()) row.alt = item.alt.trim();
          return row;
        }
        return undefined;
      })
      .filter(Boolean);
    if (press.length) images.press = press;
  }
  return Object.keys(images).length ? images : undefined;
}

function projectLinks(raw) {
  if (!Array.isArray(raw)) return undefined;
  const links = raw
    .filter((item) => isPlain(item) && typeof item.url === "string" && item.url.trim())
    .map((item) => {
      const row = { type: typeof item.type === "string" ? item.type : "other", url: item.url.trim() };
      if (typeof item.label === "string" && item.label.trim()) row.label = item.label.trim();
      return row;
    });
  return links.length ? links : undefined;
}

function projectContact(raw) {
  if (!isPlain(raw)) return undefined;
  /** @type {Record<string, Record<string, string>>} */
  const contact = {};
  for (const key of CONTACT_KEYS) {
    const entry = raw[key];
    if (!isPlain(entry)) continue;
    /** @type {Record<string, string>} */
    const row = {};
    if (typeof entry.name === "string" && entry.name.trim()) row.name = entry.name.trim();
    if (typeof entry.email === "string" && entry.email.trim()) row.email = entry.email.trim();
    if (typeof entry.url === "string" && entry.url.trim()) row.url = entry.url.trim();
    if (Object.keys(row).length) contact[key] = row;
  }
  return Object.keys(contact).length ? contact : undefined;
}

function projectTerms(raw) {
  if (!isPlain(raw)) return undefined;
  /** @type {Record<string, string>} */
  const terms = {};
  for (const key of TERM_KEYS) {
    if (TERM_VALUES.has(raw[key])) terms[key] = raw[key];
  }
  return Object.keys(terms).length ? terms : undefined;
}

function projectReleases(doc, flags) {
  const works = new Map(asArray(doc.works).filter((row) => row.id).map((row) => [row.id, row]));
  const people = new Map(asArray(doc.people).filter((row) => row.id).map((row) => [row.id, row]));
  const recordings = asArray(doc.recordings).filter((row) => row.is_sample !== true);

  return asArray(doc.releases).map((release) => {
    /** @type {Record<string, unknown>} */
    const item = {};
    if (typeof release.title === "string") item.title = release.title;
    if (typeof release.type === "string") item.type = release.type;
    if (typeof release.date === "string" && release.date.trim()) item.date = release.date.trim();
    const upc = String(release.upc ?? "").replace(/\D/g, "");
    if (upc.length === 12 || upc.length === 13) item.upc = upc;
    else if (upc.length === 14) {
      flags.push({ code: "upc_not_public", release_id: release.id ?? "", upc });
    }
    if (typeof release.label === "string" && release.label.trim()) item.label = release.label.trim();
    if (typeof release.p_line === "string" && release.p_line.trim()) item["x-p_line"] = release.p_line.trim();
    if (typeof release.c_line === "string" && release.c_line.trim()) item["x-c_line"] = release.c_line.trim();

    const tracks = recordings
      .filter((row) => row.release_id === release.id)
      .map((recording) => projectTrack(recording, works.get(recording.work_id), people));
    if (tracks.length) item.tracks = tracks;
    return item;
  });
}

function projectTrack(recording, work, people) {
  /** @type {Record<string, unknown>} */
  const track = {};
  if (typeof recording.title === "string") track.title = recording.title;
  if (typeof recording.isrc === "string" && recording.isrc.trim()) {
    track.isrc = recording.isrc.toUpperCase().replace(/[\s-]+/g, "");
  }
  if (Number.isFinite(recording.duration_ms) && recording.duration_ms > 0) {
    track.duration_sec = Math.round(recording.duration_ms / 1000);
  }
  if (recording.explicit === true) track.explicit = true;
  if (Array.isArray(recording.featuring) && recording.featuring.length) track.featuring = recording.featuring;
  if (Array.isArray(recording.producers) && recording.producers.length) track.producers = recording.producers;
  if (work && typeof work.iswc === "string" && work.iswc.trim()) track["x-iswc"] = work.iswc.trim();

  const writers = asArray(work?.parties)
    .map((party) => {
      const person = people.get(party.person_id);
      const name = isPlain(person) && typeof person.credit_name === "string" ? person.credit_name.trim() : "";
      if (!name) return undefined;
      /** @type {Record<string, string>} */
      const writer = { name };
      if (typeof party.role === "string" && party.role.trim()) writer.role = party.role.trim();
      return writer;
    })
    .filter(Boolean);
  if (writers.length) track["x-writers"] = writers;
  return track;
}

function projectPublishFlags(doc) {
  const pub = isPlain(doc.profile) && isPlain(doc.profile.public) ? doc.profile.public : {};
  const songwriter = isPlain(doc.profile) && isPlain(doc.profile.songwriter) ? doc.profile.songwriter : {};
  /** @type {Record<string, string>} */
  const extra = {};
  if (isYes(pub.publish_writer_ipi) && typeof songwriter.writer_ipi === "string" && songwriter.writer_ipi.trim()) {
    extra.writer_ipi = songwriter.writer_ipi.replace(/\D/g, "");
  }
  if (isYes(pub.publish_writer_society) && typeof songwriter.writer_society === "string" && songwriter.writer_society.trim()) {
    extra.writer_society = songwriter.writer_society.trim();
  }
  return Object.keys(extra).length ? extra : undefined;
}

function shareSum(parties) {
  const numbers = asArray(parties)
    .map((party) => party.share)
    .filter((share) => typeof share === "number" && Number.isFinite(share));
  if (!numbers.length) return null;
  return numbers.reduce((sum, share) => sum + share, 0);
}

function asArray(value) {
  return Array.isArray(value) ? value.filter(isPlain) : [];
}

function text(root, section, key) {
  if (!isPlain(root) || !isPlain(root[section])) return "";
  const value = root[section][key];
  return typeof value === "string" ? value.trim() : "";
}

function isYes(value) {
  return value === true || value === "yes";
}

function isBlank(value) {
  return typeof value === "string" && value.trim() === "";
}

function hasValue(value) {
  return value != null && !isBlank(value);
}

function isPlain(value) {
  return !!value && typeof value === "object" && !Array.isArray(value);
}

function clone(value) {
  return value === undefined ? undefined : structuredClone(value);
}

function stripEmpty(value) {
  if (value == null) return undefined;
  if (typeof value === "string") return value.trim() === "" ? undefined : value;
  if (typeof value === "number") return Number.isFinite(value) ? value : undefined;
  if (typeof value === "boolean") return value;
  if (Array.isArray(value)) {
    const items = value.map(stripEmpty).filter((item) => item !== undefined);
    return items.length ? items : undefined;
  }
  if (isPlain(value)) {
    /** @type {Record<string, unknown>} */
    const out = {};
    for (const [key, child] of Object.entries(value)) {
      const next = stripEmpty(child);
      if (next !== undefined) out[key] = next;
    }
    return Object.keys(out).length ? out : undefined;
  }
  return undefined;
}

function dateOnly(value) {
  if (value instanceof Date && !Number.isNaN(value.getTime())) return value.toISOString().slice(0, 10);
  if (typeof value !== "string") return "";
  const match = value.match(/^(\d{4}-\d{2}-\d{2})/);
  return match ? match[1] : "";
}

function toDateTime(value) {
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return new Date().toISOString();
  return date.toISOString();
}
