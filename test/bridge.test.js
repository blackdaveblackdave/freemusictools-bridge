import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { apply, BridgeError, load, project, save, shareFlags, validate } from "../src/bridge.js";

const examplePath = join(import.meta.dirname, "..", "examples", "north-platform.freemusictools.json");

function example() {
  return JSON.parse(readFileSync(examplePath, "utf8"));
}

function keysOf(value, found = new Set()) {
  if (Array.isArray(value)) {
    for (const item of value) keysOf(item, found);
    return found;
  }
  if (value && typeof value === "object") {
    for (const [key, child] of Object.entries(value)) {
      found.add(key);
      keysOf(child, found);
    }
  }
  return found;
}

test("the fictional example validates", () => {
  const errors = validate(example());
  assert.deepEqual(errors, []);
});

test("a blank or missing field does not wipe an IPI, and null does", () => {
  const base = example();
  assert.equal(base.people[0].ipi, "00000000000");
  assert.equal(base.profile.songwriter.writer_ipi, "00000000000");

  const blank = apply(base, {
    people: [{ id: base.people[0].id, ipi: "" }],
    profile: { songwriter: { writer_ipi: "   " } },
  });
  assert.equal(blank.people[0].ipi, "00000000000");
  assert.equal(blank.profile.songwriter.writer_ipi, "00000000000");
  assert.equal(blank.people[0].credit_name, "North Platform");

  const missing = apply(base, {
    people: [{ id: base.people[0].id, credit_name: "North Platform" }],
  });
  assert.equal(missing.people[0].ipi, "00000000000");
  assert.equal(missing.people[0].pro, "");
  assert.equal(missing.profile.songwriter.writer_pro, "");

  const cleared = apply(base, {
    people: [{ id: base.people[0].id, ipi: null }],
  });
  assert.equal(cleared.people[0].ipi, undefined);
  assert.equal(base.people[0].ipi, "00000000000");
});

test("save keeps unknown keys and refuses a newer revision on disk", () => {
  const dir = mkdtempSync(join(tmpdir(), "fmt-bridge-"));
  const path = join(dir, "north-platform.freemusictools.json");
  const doc = example();
  doc["x-note"] = { hello: true, "kept-on-purpose": "yes" };
  writeFileSync(path, `${JSON.stringify(doc, null, 2)}\n`);

  const opened = load(path);
  assert.deepEqual(opened.errors, []);
  assert.equal(opened.revision, 3);
  assert.equal(opened.doc["x-note"].hello, true);

  const written = save(path, opened.doc, {
    loadedRevision: opened.revision,
    now: "2026-12-06T01:40:00Z",
  });
  assert.equal(written.revision, 4);
  assert.equal(written.updated, "2026-12-06T01:40:00.000Z");
  const roundTrip = load(path);
  assert.deepEqual(roundTrip.doc["x-note"], { hello: true, "kept-on-purpose": "yes" });
  assert.equal(roundTrip.doc.profile.songwriter.writer_ipi, "00000000000");

  const newer = structuredClone(roundTrip.doc);
  newer.revision = 9;
  writeFileSync(path, `${JSON.stringify(newer, null, 2)}\n`);
  const before = readFileSync(path, "utf8");
  assert.throws(
    () => save(path, roundTrip.doc, { loadedRevision: roundTrip.revision }),
    (error) => error instanceof BridgeError && error.code === "stale_revision",
  );
  assert.equal(readFileSync(path, "utf8"), before);

  const other = structuredClone(roundTrip.doc);
  other.file_id = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
  writeFileSync(path, `${JSON.stringify({ ...newer, revision: 4 }, null, 2)}\n`);
  assert.throws(
    () => save(path, other, { loadedRevision: 4 }),
    (error) => error instanceof BridgeError && error.code === "file_id",
  );
});

test("the public projection drops private fields and keeps the release", () => {
  const doc = example();
  doc.profile.you.id_number = "1000000000";
  doc.profile.you.phone = "+1 555 0100";
  doc.profile.you.mailing_address = "1 Secret Street";
  doc.profile.you.birth_date = "1990-01-01";
  doc.artist.ids.youtube = "UCexamplechannel";
  delete doc.artist.ids.spotify;
  doc.profile.you.spotify_artist_ids = [
    "https://open.spotify.com/artist/firstArtistId",
    "secondArtistId",
  ];

  const { artist, flags } = project(doc);
  assert.equal(artist.spec, "artist.json/0.1");
  assert.equal(artist.updated, "2026-12-05");
  assert.equal(artist.identity.name, "North Platform");
  assert.equal(artist.identity.type, "solo");
  assert.equal(artist.ids.spotify, "firstArtistId");
  assert.equal(artist.ids.youtube_channel, "UCexamplechannel");
  assert.equal(artist.ids.youtube, undefined);
  assert.equal(artist.releases[0].title, "North Platform");
  assert.equal(artist.releases[0].upc, "036000291452");
  assert.equal(artist.releases[0].tracks[0].isrc, "USXXX2600001");
  assert.equal(artist.releases[0].tracks[0].duration_sec, 214);
  assert.deepEqual(artist.releases[0].tracks[0]["x-writers"], [
    { name: "North Platform", role: "composer_lyricist" },
  ]);

  const keys = keysOf(artist);
  for (const banned of ["ipi", "writer_ipi", "publisher_ipi", "sx_payee_id", "legal_name", "id_number", "share", "phone", "mailing_address", "birth_date", "evidence", "registrations", "profile"]) {
    assert.equal(keys.has(banned), false, banned);
  }
  const dumped = JSON.stringify(artist);
  assert.equal(dumped.includes("00000000000"), false);
  assert.equal(dumped.includes("1000000000"), false);
  assert.equal(dumped.includes("north@example.com"), false);
  assert.equal(dumped.includes("Example Writer"), true);
  for (const society of ["BMI", "ASCAP", "SESAC", "GMR"]) {
    assert.equal(dumped.includes(society), false, society);
  }
  assert.equal(flags.length, 0);

  doc.profile.public.publish_writer_ipi = "yes";
  const published = project(doc).artist;
  assert.equal(published["x-fmt"].writer_ipi, "00000000000");
});

test("a 14-digit UPC stays out of the public file and shares over 100 are not rescaled", () => {
  const doc = example();
  doc.releases[0].upc = "01234567890123";
  doc.works[0].parties[0].share = 70;
  doc.works[0].parties.push({
    person_id: "99999999-9999-4999-8999-999999999999",
    share: 50,
  });

  const { artist, flags } = project(doc);
  assert.equal(artist.releases[0].upc, undefined);
  assert.deepEqual(flags, [
    { code: "upc_not_public", release_id: doc.releases[0].id, upc: "01234567890123" },
  ]);

  const before = doc.works[0].parties.map((party) => party.share);
  const share = shareFlags(doc);
  assert.equal(share[0].pie, "composition");
  assert.equal(share[0].sum, 120);
  assert.deepEqual(doc.works[0].parties.map((party) => party.share), before);
});

test("RegKeeper filing fields validate, and a blank import does not clear them", () => {
  const doc = example();
  assert.deepEqual(validate(doc), []);
  assert.equal(doc.profile.you.legal_name, "Example Writer");
  assert.equal(doc.profile.songwriter.writer_role, "Composer/Author");
  assert.equal(doc.profile.publisher.publisher_ipi, "00000000001");
  assert.equal(doc.profile.royalties.sx_claim_basis, "Copyright Owner");
  assert.equal(doc.profile.royalties.sx_payee_id, "SX-EXAMPLE-0001");
  assert.equal(doc.profile.master.master_owner, "Example Writer");
  assert.equal(doc.works[0].publisher, "self-published");
  assert.equal(doc.recordings[0].isrc, "USXXX2600001");
  assert.equal(doc.registrations.find((row) => row.org === "sx").status, "missing");
  assert.equal(doc.registrations.find((row) => row.org === "pro").status, "missing");
  assert.equal(doc.people[0].pro, "");
  assert.equal(doc.people[0].society, "");
  assert.equal(doc.profile.songwriter.writer_pro, "");
  assert.equal(doc.profile.songwriter.writer_society, "");

  const named = apply(doc, {
    people: [{ id: doc.people[0].id, pro: "SAYCO", society: "SAYCO" }],
    profile: { songwriter: { writer_pro: "SAYCO", writer_society: "SAYCO" } },
  });
  assert.equal(named.people[0].pro, "SAYCO");
  const keptSociety = apply(named, {
    people: [{ id: doc.people[0].id, pro: "" }],
  });
  assert.equal(keptSociety.people[0].pro, "SAYCO");
  assert.equal(keptSociety.people[0].society, "SAYCO");

  doc.registrations[0].date = "2026-04-02";
  doc.registrations[0].evidence = "https://example.com/filing";
  const kept = apply(doc, {
    works: [{ id: doc.works[0].id, publisher: "  " }],
    profile: {
      publisher: { publisher_ipi: "" },
      royalties: { sx_payee_id: "" },
    },
    registrations: [
      { id: "55555555-5555-4555-8555-555555555555", date: "", evidence: "" },
    ],
  });
  assert.equal(kept.works[0].publisher, "self-published");
  assert.equal(kept.works[0].title, "North Platform");
  assert.equal(kept.profile.publisher.publisher_ipi, "00000000001");
  assert.equal(kept.profile.publisher.publisher_name, "self-published");
  assert.equal(kept.profile.royalties.sx_payee_id, "SX-EXAMPLE-0001");
  assert.equal(kept.profile.royalties.sx_claim_basis, "Copyright Owner");
  assert.equal(kept.registrations[0].date, "2026-04-02");
  assert.equal(kept.registrations[0].evidence, "https://example.com/filing");
  assert.equal(kept.registrations[0].status, "missing");

  const bad = example();
  bad.profile.royalties.sx_claim_basis = "Licensee";
  const errors = validate(bad);
  assert.equal(errors.some((error) => error.includes("sx_claim_basis")), true);
});

test("a registration status does not move backward unless confirmed", () => {
  const base = {
    registrations: [
      { id: "55555555-5555-4555-8555-555555555555", org: "pro", status: "registered" },
    ],
  };
  const held = apply(base, {
    registrations: [{ id: base.registrations[0].id, status: "unknown" }],
  });
  assert.equal(held.registrations[0].status, "registered");

  const submitted = apply(
    { registrations: [{ id: base.registrations[0].id, org: "mlc", status: "submitted" }] },
    { registrations: [{ id: base.registrations[0].id, status: "missing" }] },
  );
  assert.equal(submitted.registrations[0].status, "submitted");

  const confirmed = apply(
    base,
    { registrations: [{ id: base.registrations[0].id, status: "missing" }] },
    { confirmStatus: true },
  );
  assert.equal(confirmed.registrations[0].status, "missing");
});
