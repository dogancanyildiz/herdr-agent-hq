import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";

// spotify.js imports herdr; load only the block between the <pure> markers.
const src = fs.readFileSync(new URL("./spotify.js", import.meta.url), "utf8");
const start = src.indexOf("// <pure>"), end = src.indexOf("// </pure>");
assert.ok(start >= 0 && end > start, "pure markers missing in spotify.js");
const tmp = path.join(os.tmpdir(), `hq-spotify-pure-${process.pid}.mjs`);
fs.writeFileSync(tmp, src.slice(start + "// <pure>".length, end));
const { SEP, readScript, actionScript, parseSpotify, deniedOf } = await import(pathToFileURL(tmp).href);
try { fs.unlinkSync(tmp); } catch {}

const U = "\u001f";

test("separator is the unit separator, not a printable character", () => {
  assert.equal(SEP, U);
  assert.match(readScript, /ASCII character 31/);
});

test("every script talks to Spotify only inside an 'is running' guard", () => {
  for (const s of [readScript, actionScript("playpause"), actionScript("next track")]) {
    const guardAt = s.indexOf('if application "Spotify" is running then');
    const tellAt = s.indexOf('tell application "Spotify"');
    assert.ok(guardAt >= 0 && tellAt > guardAt, s);
    assert.match(s, /else\n\s*return "closed"\nend if$/);
  }
});

test("position leaves the script as whole milliseconds (no locale decimal)", () => {
  assert.match(readScript, /round \(\(player position\) \* 1000\)\) as integer/);
});

test("empty and closed", () => {
  assert.equal(parseSpotify("").state, "empty");
  assert.equal(parseSpotify(null).state, "empty");
  assert.deepEqual(parseSpotify("closed\n"), { state: "closed", name: "", artist: "", duration: 0, position: 0 });
});

test("paused track with Turkish names", () => {
  assert.deepEqual(parseSpotify(`paused${U}198000${U}42500${U}Çağrı Şensoy${U}İstanbul'da\n`), {
    state: "paused", name: "İstanbul'da", artist: "Çağrı Şensoy", duration: 198000, position: 42500,
  });
});

test("names with ¦, | or extra separators stay whole", () => {
  const t = parseSpotify(`playing${U}1000${U}10${U}A¦B${U}x | y${U}z`);
  assert.equal(t.artist, "A¦B");
  assert.equal(t.name, `x | y${U}z`);
  assert.equal(t.duration, 1000);
});

test("missing artist/name and bad numbers", () => {
  const t = parseSpotify(`playing${U}abc${U}12,5${U}missing value${U}missing value`);
  assert.deepEqual(t, { state: "playing", name: "", artist: "", duration: 0, position: 0 });
});

test("deniedOf: only a failed run with -1743", () => {
  assert.equal(deniedOf({ code: 1, stderr: "execution error: Not authorized to send Apple events to Spotify. (-1743)" }), true);
  assert.equal(deniedOf({ code: 0, stdout: "closed", stderr: "" }), false);
  assert.equal(deniedOf({ code: 1, stderr: "syntax error (-2741)" }), false);
});
