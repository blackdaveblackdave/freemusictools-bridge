import assert from "node:assert/strict";
import test from "node:test";
import { load } from "../src/bridge.js";
import { renderCatalog } from "../demo/render.js";
import { createDemoServer, examplePath } from "../demo/server.js";

const societies = ["BMI", "ASCAP", "SESAC", "GMR", "SOCAN", "PRS", "SAYCO"];

test("the demo page is the example file, with PRO left blank", () => {
  const loaded = load(examplePath);
  assert.deepEqual(loaded.errors, []);
  assert.equal(loaded.doc.people[0].pro, "");
  assert.equal(loaded.doc.profile.songwriter.writer_pro, "");
  assert.equal(loaded.doc.works[0].parties[0].share, null);

  const html = renderCatalog(loaded);
  assert.match(html, /<h1>North Platform<\/h1>/);
  assert.match(html, /A fictional act used to show the shared file/);
  assert.match(html, /<h3>North Platform<\/h3>/);
  assert.match(html, /Single/);
  assert.match(html, /2026-04-01/);
  assert.match(html, /ISRC USXXX2600001/);
  assert.match(html, /3:34/);
  assert.match(html, /Example Writer/);
  assert.match(html, /data-pie="composition" data-share="not-said">Not said/);
  assert.match(html, /data-pie="master" data-share="100">100%/);
  assert.match(html, /data-label="Role">composer lyricist<\/td>\s*<td data-label="Share" data-pie="composition"/);
  assert.match(html, /data-label="Role"><\/td>\s*<td data-label="Share" data-pie="master"/);
  assert.match(html, /data-pro="blank">Blank/);
  assert.match(html, /data-org="pro" data-status="missing"/);
  assert.match(html, /Their PRO/);
  assert.match(html, /data-org="mlc" data-status="unknown"/);
  assert.match(html, /The MLC/);
  assert.match(html, /data-org="sx" data-status="missing"/);
  assert.match(html, /SoundExchange/);
  assert.match(html, /Added with the release\. Not filed yet\./);
  assert.match(html, /Schema check passed/);
  assert.equal((html.match(/data-pro="blank"/g) ?? []).length, 3);

  for (const society of societies) {
    assert.equal(html.includes(society), false, society);
  }
});

test("a PRO the file actually names is shown, and a blank one stays blank", () => {
  const loaded = load(examplePath);
  loaded.doc.people[0].pro = "SAYCO";
  const named = renderCatalog(loaded);
  assert.match(named, /data-pro="set">SAYCO/);
  assert.match(named, /data-pro="blank">Blank/);

  loaded.doc.profile.songwriter.writer_pro = "SAYCO";
  const both = renderCatalog(loaded);
  assert.equal(both.includes('data-pro="blank"'), false);
  assert.match(both, /data-pro="set">SAYCO/);
});

test("an album lists each of its songs", () => {
  const loaded = load(examplePath);
  loaded.doc.releases[0].type = "album";
  loaded.doc.releases[0].title = "North Collection";
  const second = structuredClone(loaded.doc.recordings[0]);
  second.id = "44444444-4444-4444-8444-444444444445";
  second.title = "Second Platform";
  second.isrc = "USXXX2600002";
  loaded.doc.recordings.push(second);

  const html = renderCatalog(loaded);
  assert.match(html, /North Collection/);
  assert.match(html, /class="badge">Album</);
  assert.match(html, /<h4>North Platform<\/h4>/);
  assert.match(html, /<h4>Second Platform<\/h4>/);
  assert.match(html, /ISRC USXXX2600002/);
});

test("the demo server serves the example and nothing else", async () => {
  const server = createDemoServer();
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  try {
    const { port } = server.address();
    const response = await fetch(`http://127.0.0.1:${port}/`);
    assert.equal(response.status, 200);
    assert.match(response.headers.get("content-type") ?? "", /text\/html/);
    const html = await response.text();
    assert.match(html, /<h1>North Platform<\/h1>/);
    assert.match(html, /data-pro="blank">Blank/);
    assert.match(html, /data-org="mlc" data-status="unknown"/);
    assert.match(html, /SoundExchange/);
    assert.match(html, /Not said/);
    for (const society of societies) {
      assert.equal(html.includes(society), false, society);
    }

    const missing = await fetch(`http://127.0.0.1:${port}/examples/north-platform.freemusictools.json`);
    assert.equal(missing.status, 404);
  } finally {
    await new Promise((resolve, reject) => {
      server.close((error) => (error ? reject(error) : resolve()));
    });
  }
});
