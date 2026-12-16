// hq-issues on disk: a private repository's issues are never written and an old
// file of them is removed; a public one is written; the focused terminal is read
// again only when its key changes.
import assert from "node:assert/strict";
import test from "node:test";
import { cacheName, repoOfCache, persist, forgetPrivate, empty, emptyOnce, readKey, needsRead, STALE_MS, pictureDir, PRIVATE_IMAGES, PUBLIC_IMAGES } from "../cache.js";

// The few fs/promises calls the mod uses, in memory.
function memoryFs(files = {}) {
  const fs = {
    files: { ...files }, dirs: new Set(),
    mkdir: async (dir) => { fs.dirs.add(dir); },
    writeFile: async (path, text) => { fs.files[path] = text; },
    readdir: async (dir) => {
      const names = Object.keys(fs.files).filter((p) => p.startsWith(`${dir}/`)).map((p) => p.slice(dir.length + 1));
      if (!names.length && !fs.dirs.has(dir)) throw new Error("ENOENT");
      return names;
    },
    unlink: async (path) => { if (!(path in fs.files)) throw new Error("ENOENT"); delete fs.files[path]; },
    exists: async (path) => path in fs.files,
  };
  return fs;
}

const DIR = "/home/data/hq-issues";
const store = { issues: [{ number: 1, title: "secret" }], known: {}, synced: 1, full: 1 };

test("cache file names map back to their repository", () => {
  assert.equal(cacheName("o-1/r.x_y"), "repo-o-1__r.x_y.json");
  assert.equal(repoOfCache(cacheName("o-1/r.x_y")), "o-1/r.x_y");
  assert.equal(repoOfCache("repo-a__b__c.json"), "a/b__c");
  for (const name of ["icons", "repo-.json", "repo-a.json", "other.json", "repo-a__b.json.tmp"]) assert.equal(repoOfCache(name), null, name);
});

test("a public repository's store is written", async () => {
  const fs = memoryFs();
  await persist(fs, DIR, "o/public", store, true);
  assert.deepEqual(JSON.parse(fs.files[`${DIR}/repo-o__public.json`]), store);
});

test("a private repository's store is never written, and an old file of it goes", async () => {
  const fs = memoryFs({ [`${DIR}/repo-o__private.json`]: "old" });
  await persist(fs, DIR, "o/private", store, false);
  assert.deepEqual(fs.files, {});
  await persist(fs, DIR, "o/private", store, false); // nothing to remove: no error
  assert.deepEqual(fs.files, {});
});

test("an unknown visibility writes nothing and removes nothing", async () => {
  const fs = memoryFs({ [`${DIR}/repo-o__r.json`]: "old" });
  await persist(fs, DIR, "o/r", store, null);
  await persist(fs, DIR, "o/new", store, null);
  assert.deepEqual(fs.files, { [`${DIR}/repo-o__r.json`]: "old" });
});

test("on start, cache files of private repositories are removed", async () => {
  const fs = memoryFs({
    [`${DIR}/repo-o__private.json`]: "p", [`${DIR}/repo-o__public.json`]: "q", [`${DIR}/repo-o__gone.json`]: "g",
    [`${DIR}/notes.txt`]: "n",
  });
  const visibility = { "o/private": false, "o/public": true, "o/gone": null };
  const asked = [];
  const removed = await forgetPrivate(fs, DIR, async (repo) => { asked.push(repo); return visibility[repo]; });
  assert.deepEqual(removed, ["o/private"]);
  assert.deepEqual(Object.keys(fs.files).sort(), [`${DIR}/notes.txt`, `${DIR}/repo-o__gone.json`, `${DIR}/repo-o__public.json`]);
  assert.deepEqual(asked.sort(), ["o/gone", "o/private", "o/public"]);
  assert.deepEqual(await forgetPrivate(memoryFs(), "/missing", async () => false), []);
});

test("the private image folder is emptied", async () => {
  const fs = memoryFs({ [`${DIR}/private-images/a.png`]: "a", [`${DIR}/private-images/b.png`]: "b", [`${DIR}/images/c.png`]: "c" });
  await empty(fs, `${DIR}/private-images`);
  await empty(fs, "/missing");
  assert.deepEqual(Object.keys(fs.files), [`${DIR}/images/c.png`]);
});

test("the terminal is read again only when its key changes", () => {
  const info = { turn: 3, status: { state: "working", msg: "Reading a file" }, status_ms: 1, title: "claude", cols: 120 };
  const key = readKey("t1", "o/r", info);
  // Nothing that matters changed: same key, so no `hc read`.
  assert.equal(readKey("t1", "o/r", { ...info, status: { state: "working", msg: "Another step" }, status_ms: 2, cols: 80 }), key);
  assert.equal(readKey("t1", "o/r", { ...info }), key);
  // Each of these is worth a read.
  for (const [what, other] of [
    ["terminal", readKey("t2", "o/r", info)], ["repo", readKey("t1", "o/x", info)],
    ["turn", readKey("t1", "o/r", { ...info, turn: 4 })], ["state", readKey("t1", "o/r", { ...info, status: { state: "done" } })],
    ["title", readKey("t1", "o/r", { ...info, title: "zsh" })], ["no status", readKey("t1", "o/r", { ...info, status: null })],
  ]) assert.notEqual(other, key, what);
});

test("images go to the long-lived folder only for a repository known to be public", () => {
  assert.equal(pictureDir(true), PUBLIC_IMAGES);
  assert.equal(pictureDir(false), PRIVATE_IMAGES);
  assert.equal(pictureDir(null), PRIVATE_IMAGES);
  assert.equal(pictureDir(undefined), PRIVATE_IMAGES);
});

test("images/ from before the split is emptied once, then kept", async () => {
  const dir = "/home/data/hq-issues/images";
  const fs = memoryFs({ [`${dir}/a.png`]: "private shot", [`${dir}/b.png`]: "x" });
  assert.equal(await emptyOnce(fs, dir), true);
  assert.deepEqual(Object.keys(fs.files), [`${dir}/.private-split`]);
  fs.files[`${dir}/c.png`] = "public";
  assert.equal(await emptyOnce(fs, dir), false);
  assert.ok(`${dir}/c.png` in fs.files);
});

test("a long turn is read again after STALE_MS even with the same key", () => {
  const key = readKey("t1", "o/r", { turn: 3, status: { state: "working" } });
  assert.equal(needsRead(key, null, 0), true);
  const last = { key, at: 1000 };
  assert.equal(needsRead(key, last, 1000 + STALE_MS - 1), false);
  assert.equal(needsRead(key, last, 1000 + STALE_MS), true);
  assert.equal(needsRead("other", last, 1001), true);
});
