import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";

const src = fs.readFileSync(new URL("./spaceops.js", import.meta.url), "utf8");
const start = src.indexOf("// <pure>");
const end = src.indexOf("// </pure>");
assert.ok(start >= 0 && end > start, "pure helpers markers missing in spaceops.js");
const tmp = path.join(os.tmpdir(), `hq-spaceops-pure-${process.pid}.mjs`);
fs.writeFileSync(tmp, src.slice(start + "// <pure>".length, end));
const { folderName } = await import(pathToFileURL(tmp).href);
try { fs.unlinkSync(tmp); } catch {}

test("folderName strips separators, leading dots and surrounding whitespace", () => {
  assert.equal(folderName("  ../My\\Folder/name  "), "-My-Folder-name");
  assert.equal(folderName("...hidden"), "hidden");
  assert.equal(folderName("  "), "");
});
