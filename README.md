# freemusictools-bridge

A draft of one private JSON file that Free Music Tools, Music Biz Wiki, RegKeeper, and artist.json can share. The user saves it, loads it, and carries it. There is no account, and this repo does not store anyone's catalog.

Nothing here talks to those apps. The file is a proposal you can open and argue with.

## The file

`{artist-slug}.freemusictools.json`

`spec` is `freemusictools/0.1`. One catalog lives in `works`, `releases`, and `recordings`. The public artist page is a view of that catalog plus the `artist` section, not a second copy. Registration status lives on the work (performing-rights organization, The MLC) or the recording (SoundExchange). Music Biz Wiki is a list of note slugs, not the essays.

The worked example is fictional: [examples/north-platform.freemusictools.json](examples/north-platform.freemusictools.json). The draft schema is [schema/freemusictools.schema.json](schema/freemusictools.schema.json).

In that example the public bio came from an artist.json-shaped edit, and the recording was added the way RegKeeper adds a song. Opening the same file in artist.json shows the single. Opening it in RegKeeper shows a song whose performing-rights filing is still missing, and a pointer at the wiki note `registrations`.

## Rules that keep one file from eating itself

- An ISRC is the recording. A UPC is the release. An ISWC is the work. A UUID is the row. Titles do not merge rows.
- A missing field does not clear a value. artist.json does not know your IPI, so loading it must not erase one.
- Shares are one pie of 100 for the song and another for the master. Empty is "not said," not 100 percent.
- A `registered` or `submitted` status is not replaced by `unknown` on import unless a person confirms it.
- Stage name and legal name stay in different fields.
- Id numbers, addresses, shares, and evidence links never go into the public artist.json projection.
- A tool that saves the file keeps keys it does not understand. A tool that cannot do that may read and must not write.
- If the file on disk has a higher `revision` than the copy you loaded, do not save over it.
- Spotify secrets, passwords, audio, and signed PDFs are not in the file.

## Where the pieces live today

| Tool | What a person carries now |
| --- | --- |
| [Free Music Tools](https://freemusictools.org) | A private artist-and-rights profile, a `catalog.json`, and a browser vault. An opt-in cloud vault exists. This file is meant to replace that carry, not to be uploaded there. |
| [artist.json](https://github.com/blackdaveblackdave/artist.json) | One public `artist.json` 0.1 document. Browser draft only. |
| [RegKeeper](https://github.com/blackdaveblackdave/regkeeper) | A local SQLite vault, or `regkeeper-backup-*.json`. |
| [Music Biz Wiki](https://github.com/blackdaveblackdave/musicbizwiki) | Nothing. Eleven study notes. This file only points at a slug. |

Open collection of the site's modules: [colomborkrdz/free-music-tools-open](https://github.com/colomborkrdz/free-music-tools-open).

## Library

`src/bridge.js` loads, validates, and saves one `freemusictools/0.1` file. It does not talk to the four apps.

```bash
npm install
npm test
npm run demo
```

`npm run demo` copies [examples/north-platform.freemusictools.json](examples/north-platform.freemusictools.json) to one local file and opens two apps on it. Song registration is http://127.0.0.1:4173. The artist page is http://127.0.0.1:4174. Both call `load()`, `apply()`, and `save()` on that file. Registration can edit a release and add an ISRC. The artist page shows the public artist and the releases, and adding an album or an ISRC there writes the same file. A blank field does not clear a value. PRO stays blank unless the file names one. Nothing is uploaded.

- `load(path)` reads the file and reports schema errors. Keys the schema does not know stay on the object.
- `apply(base, patch)` folds a partial source in. A missing field and a blank string leave the current value in place, so an artist.json document that has no IPI does not erase one. `null` clears. `registered` and `submitted` are not replaced by `unknown` or `missing` unless you pass `{ confirmStatus: true }`.
- `save(path, doc, { loadedRevision })` writes the whole file, adds one to `revision`, and refuses when the file on disk is newer than `loadedRevision` or has a different `file_id`. Spotify client id and secret are dropped on the way out. Sample recordings are not written.
- `project(doc)` returns `{ artist, flags }`. `artist` is an `artist.json/0.1` document: the public section plus releases built from the catalog. Legal name, id number, address, phone, email, shares, and IPI stay out, unless `publish_writer_ipi` or `publish_writer_society` is `yes`. A 14-digit UPC is listed in `flags` and left out of the public file. Duration is seconds, rounded from milliseconds.
- `shareFlags(doc)` reports a composition or master pie that adds up past 100. It does not change the numbers.

## Not in this repo

No sync, no accounts, and no changes to the four apps. The demo listens on loopback. Its working copy stays on this machine. `0.1` is not locked. Joining two catalogs on ISRC is specified and not implemented here.
