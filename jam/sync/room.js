// Lives in the jukebox's src/ so it survives when jam/ goes. On disk and in Node/Wrangler
// this climbs out to ../../src/room-protocol.js; when Jam is served at /, the URL lands on
// /src/room-protocol.js, filled by jam/scripts/lib/files.js.
export * from '../../src/room-protocol.js'
