// hq-issues text: English and Turkish tables have the same keys, every key the views
// pass to tr() is in them, and no view draws an English literal around tr().
import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { EN, TR, translate } from "../strings.js";

const dir = dirname(fileURLToPath(import.meta.url)) + "/..";
const sources = Object.fromEntries(["main.js", "viewer.js"].map((f) => [f, readFileSync(`${dir}/${f}`, "utf8")]));

// The source of every call to `name(`, with its nested parentheses.
function calls(src, name) {
  const out = [];
  for (const m of src.matchAll(new RegExp(`\\b${name}\\(`, "g"))) {
    let depth = 0, i = m.index + name.length;
    for (; i < src.length; i++) {
      if (src[i] === "(") depth++;
      else if (src[i] === ")" && --depth === 0) break;
    }
    out.push(src.slice(m.index, i + 1));
  }
  return out;
}

test("English and Turkish tables have the same keys", () => {
  assert.deepEqual(Object.keys(TR).sort(), Object.keys(EN).sort());
  for (const [k, v] of Object.entries(EN)) assert.ok(v, `empty English text: ${k}`);
});

test("every key the views use is in the tables", () => {
  const used = new Set();
  for (const src of Object.values(sources)) {
    for (const call of [...calls(src, "tr"), ...calls(src, "muted")]) for (const m of call.matchAll(/(?<![=!]==\s*)"([\w.]+)"/g)) used.add(m[1]); // not the values compared against
  }
  // Keys built from data.
  for (const key of ["newest", "oldest", "updated", "stale", "comments"]) used.add(`sort.${key}`).add(`sortShort.${key}`);
  for (let n = 0; n < 12; n++) used.add(`month.${n}`);
  for (const role of ["OWNER", "MEMBER", "COLLABORATOR", "CONTRIBUTOR"]) used.add(`role.${role}`);
  const missing = [...used].filter((k) => !(k in EN));
  assert.deepEqual(missing, [], "missing keys: " + missing.join(", "));
  assert.ok(used.size > 90, `only ${used.size} keys found: the scan broke`);
});

test("no view draws English text without tr()", () => {
  for (const [file, src] of Object.entries(sources)) {
    const literal = [...src.matchAll(/\.child\(\s*["`]([A-Za-z][^"`]*)["`]/g)].map((m) => m[1]);
    assert.deepEqual(literal, [], `${file} draws untranslated text`);
    assert.doesNotMatch(src, /placeholder:\s*"/, `${file} has an untranslated placeholder`);
  }
});

test("translate fills names in and falls back to English", () => {
  assert.equal(translate("openCount", "tr", { n: 12 }), "Açık 12");
  assert.equal(translate("ago.dateYear", "tr", { day: 21, month: "Eyl", year: 2025 }), "21 Eyl 2025");
  assert.equal(translate("ago.dateYear", "en", { day: 21, month: "Sep", year: 2025 }), "on Sep 21, 2025");
  assert.equal(translate("openCount", null, { n: "300+" }), "Open 300+");
  assert.equal(translate("openCount", "de", { n: 1 }), "Open 1");
  assert.equal(translate("issues", undefined), "Issues");
  assert.equal(translate("ev.milestone", "tr"), "");
  assert.equal(translate("no.such.key", "tr"), "no.such.key");
});
