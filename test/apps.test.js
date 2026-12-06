import assert from "node:assert/strict";
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { load } from "../src/bridge.js";
import { createArtistServer } from "../demo/artist-app.js";
import { createRegistrationServer } from "../demo/registration.js";
import { examplePath, savePatch, seedSharedFile } from "../demo/store.js";

const societies = ["BMI", "ASCAP", "SESAC", "GMR", "SOCAN", "PRS", "SAYCO"];

function listen(server) {
  return new Promise((resolve) => {
    server.listen(0, "127.0.0.1", () => resolve(server.address().port));
  });
}

function close(server) {
  return new Promise((resolve, reject) => {
    server.close((error) => (error ? reject(error) : resolve()));
  });
}

async function post(url, fields) {
  const response = await fetch(url, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams(fields),
  });
  assert.equal(response.status, 200);
  return response.text();
}

test("the two apps share the example file, and a blank field does not clear a value", async () => {
  const exampleBefore = readFileSync(examplePath, "utf8");
  const dir = mkdtempSync(join(tmpdir(), "fmt-demo-"));
  const filePath = seedSharedFile(join(dir, "north-platform.freemusictools.json"));
  const registration = createRegistrationServer(filePath);
  const artist = createArtistServer(filePath);
  const registrationPort = await listen(registration);
  const artistPort = await listen(artist);
  const registrationUrl = `http://127.0.0.1:${registrationPort}/`;
  const artistUrl = `http://127.0.0.1:${artistPort}/`;

  try {
    const first = await fetch(registrationUrl);
    const registrationHtml = await first.text();
    assert.equal(first.status, 200);
    assert.match(registrationHtml, /Song registration/);
    assert.match(registrationHtml, /<h1>North Platform<\/h1>/);
    assert.match(registrationHtml, /Single/);
    assert.match(registrationHtml, /ISRC USXXX2600001/);
    assert.match(registrationHtml, /data-pro="blank">Blank/);
    assert.match(registrationHtml, /data-pie="composition" data-share="not-said">Not said/);
    assert.match(registrationHtml, /data-pie="master" data-share="100">100%/);
    assert.match(registrationHtml, /data-org="pro" data-status="missing"/);
    assert.match(registrationHtml, /data-org="mlc" data-status="unknown"/);
    assert.match(registrationHtml, /data-org="sx" data-status="missing"/);
    assert.match(registrationHtml, /SoundExchange/);
    for (const society of societies) assert.equal(registrationHtml.includes(society), false, society);

    const opened = load(filePath);
    const release = opened.doc.releases[0];
    await post(`${registrationUrl}releases`, {
      id: release.id,
      title: release.title,
      type: "album",
      date: release.date,
      label: "",
      artist: release.artist,
      upc: release.upc,
    });
    await post(`${registrationUrl}songs`, {
      release_id: release.id,
      title: "Pier",
      isrc: "US-XXX-26-00002",
    });

    const afterRegistration = load(filePath);
    assert.equal(afterRegistration.doc.releases[0].type, "album");
    assert.equal(afterRegistration.doc.releases[0].label, "North Platform");
    assert.equal(afterRegistration.doc.releases[0].p_line, "2026 Example Writer");
    assert.equal(afterRegistration.doc.profile.songwriter.writer_ipi, "00000000000");
    assert.equal(afterRegistration.doc.profile.songwriter.writer_pro, "");
    assert.equal(afterRegistration.doc.people[0].pro, "");
    assert.equal(afterRegistration.doc.people[0].ipi, "00000000000");
    assert.equal(afterRegistration.doc.recordings[1].isrc, "USXXX2600002");
    assert.equal(afterRegistration.doc.recordings[1].master_owners[0].share, null);
    assert.equal(afterRegistration.doc.works[1].parties[0].share, null);
    assert.equal(afterRegistration.revision, 5);

    const artistHtml = await (await fetch(artistUrl)).text();
    assert.match(artistHtml, /Artist page/);
    assert.match(artistHtml, /data-type="album"/);
    assert.match(artistHtml, /data-isrc="USXXX2600002"/);
    assert.match(artistHtml, /Pier/);
    assert.equal(artistHtml.includes("north@example.com"), false);
    assert.equal(artistHtml.includes("00000000000"), false);
    for (const society of societies) assert.equal(artistHtml.includes(society), false, society);

    await post(`${artistUrl}albums`, { title: "Harbor Lights", date: "2026-12-06" });
    const withAlbum = load(filePath);
    const harbor = withAlbum.doc.releases.find((row) => row.title === "Harbor Lights");
    assert.equal(harbor.type, "album");
    await post(`${artistUrl}songs`, {
      release_id: harbor.id,
      title: "Lantern",
      isrc: "USXXX2600003",
    });

    const shared = load(filePath);
    assert.equal(shared.doc.people[0].pro, "");
    assert.equal(shared.doc.profile.songwriter.writer_pro, "");
    assert.equal(shared.doc.profile.songwriter.writer_ipi, "00000000000");
    const lantern = shared.doc.recordings.find((row) => row.isrc === "USXXX2600003");
    assert.ok(lantern);
    const pro = shared.doc.registrations.find((row) => row.subject_id === lantern.work_id && row.org === "pro");
    const mlc = shared.doc.registrations.find((row) => row.subject_id === lantern.work_id && row.org === "mlc");
    const sx = shared.doc.registrations.find((row) => row.subject_id === lantern.id && row.org === "sx");
    assert.equal(pro.status, "missing");
    assert.equal(mlc.status, "unknown");
    assert.equal(sx.status, "missing");

    const roundTrip = await (await fetch(registrationUrl)).text();
    assert.match(roundTrip, /Harbor Lights/);
    assert.match(roundTrip, /Lantern/);
    assert.match(roundTrip, /ISRC USXXX2600003/);
    assert.match(roundTrip, /data-pro="blank">Blank/);
    for (const society of societies) assert.equal(roundTrip.includes(society), false, society);

    const missing = await fetch(`${registrationUrl}examples/north-platform.freemusictools.json`);
    assert.equal(missing.status, 404);
    assert.equal(readFileSync(examplePath, "utf8"), exampleBefore);
  } finally {
    await close(registration);
    await close(artist);
  }
});

test("a patch that leaves IPI out does not clear it", () => {
  const dir = mkdtempSync(join(tmpdir(), "fmt-demo-"));
  const filePath = seedSharedFile(join(dir, "north-platform.freemusictools.json"));
  const before = load(filePath);
  savePatch(filePath, {
    releases: [{ id: before.doc.releases[0].id, title: "North Platform" }],
    people: [{ id: before.doc.people[0].id, credit_name: "North Platform", pro: "" }],
  });
  const after = load(filePath);
  assert.equal(after.doc.people[0].ipi, "00000000000");
  assert.equal(after.doc.people[0].pro, "");
  assert.equal(after.doc.profile.songwriter.writer_ipi, "00000000000");
  assert.equal(after.doc.releases[0].p_line, "2026 Example Writer");
});
