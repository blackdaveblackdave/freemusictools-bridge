/**
 * Starts the two local apps on one shared freemusictools file.
 * The file is a fresh copy of the fictional example. Nothing is uploaded.
 */

import { fileURLToPath } from "node:url";
import { createArtistServer } from "./artist-app.js";
import { createRegistrationServer } from "./registration.js";
import { examplePath, seedSharedFile, sharedPath } from "./store.js";

export { examplePath, sharedPath, seedSharedFile };
export { createRegistrationServer } from "./registration.js";
export { createArtistServer } from "./artist-app.js";

const entry = process.argv[1] ? fileURLToPath(import.meta.url) === process.argv[1] : false;
if (entry) {
  const registrationPort = Number(process.env.REG_PORT) || 4173;
  const artistPort = Number(process.env.ARTIST_PORT) || 4174;
  seedSharedFile(sharedPath, examplePath);
  const registrationUrl = `http://127.0.0.1:${registrationPort}`;
  const artistUrl = `http://127.0.0.1:${artistPort}`;
  const registration = createRegistrationServer(sharedPath, { peerUrl: artistUrl });
  const artist = createArtistServer(sharedPath, { peerUrl: registrationUrl });
  registration.listen(registrationPort, "127.0.0.1", () => {
    console.log(`Song registration  ${registrationUrl}`);
  });
  artist.listen(artistPort, "127.0.0.1", () => {
    console.log(`Artist page        ${artistUrl}`);
    console.log("Shared file        demo/data/north-platform.freemusictools.json");
    console.log("Copied from        examples/north-platform.freemusictools.json");
  });
}
