import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";

const root = path.resolve(new URL("../..", import.meta.url).pathname);
const i18n = path.join(root, "mods/hq/i18n");
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "hq-i18n-"));
const enText = fs.readFileSync(path.join(i18n, "en.js"), "utf8");
const trText = fs.readFileSync(path.join(i18n, "tr.js"), "utf8");
fs.writeFileSync(path.join(tmp, "en.mjs"), enText.replace("export default", "export default"));
fs.writeFileSync(path.join(tmp, "tr.mjs"), trText);
fs.writeFileSync(path.join(tmp, "locales.mjs"), fs.readFileSync(path.join(i18n, "locales.js"), "utf8").replaceAll("./en.js", "./en.mjs").replaceAll("./tr.js", "./tr.mjs"));
const { default: en } = await import(pathToFileURL(path.join(tmp, "en.mjs")));
const { default: tr } = await import(pathToFileURL(path.join(tmp, "tr.mjs")));
const locales = await import(pathToFileURL(path.join(tmp, "locales.mjs")));
const index = fs.readFileSync(path.join(i18n, "index.js"), "utf8");
const pure = index.slice(index.indexOf("// <pure>") + 9, index.indexOf("// </pure>"));
const pureFile = path.join(tmp, "pure.mjs");
fs.writeFileSync(pureFile, pure);
const { translate } = await import(pathToFileURL(pureFile));

test("translation falls back from selected locale to English to key", () => {
  assert.equal(translate({ strings: { x: "Türkçe" } }, en, "x"), "Türkçe");
  assert.equal(translate({ strings: {} }, en, "nav.workview"), "WORK");
  assert.equal(translate({ strings: {} }, en, "unknown.key"), "unknown.key");
});

test("translation fills placeholders and selects plural forms", () => {
  assert.equal(translate(en, en, "common.loginRequired", { name: "Claude" }), "Login required for Claude");
  const locale = { plural: (n) => n === 1 ? "one" : "other", strings: { count: { one: "{n} item", other: "{n} items" } } };
  assert.equal(translate(locale, en, "count", { n: 1 }), "1 item");
  assert.equal(translate(locale, en, "count", { n: 2 }), "2 items");
  assert.equal(translate({ strings: { count: { one: "one", other: "many" } } }, en, "count", { n: 1 }), "one");
  assert.equal(translate({ strings: { count: { one: "one", other: "many" } } }, en, "count", { n: 3 }), "many");
});

test("English and Turkish dictionaries contain the same keys", () => {
  const a = Object.keys(en.strings), b = Object.keys(tr.strings);
  assert.deepEqual(a.filter((key) => !b.includes(key)), []);
  assert.deepEqual(b.filter((key) => !a.includes(key)), []);
});

test("locale grammar formatters retain Turkish suffix behavior", () => {
  assert.equal(tr.fmt.turkishAccusative("kapak"), "kapağı");
  assert.equal(tr.fmt.turkishAccusative("30"), "30'u");
  assert.equal(tr.fmt.turkishPercentDative(0), "a");
  assert.equal(tr.fmt.turkishPercentDative(7), "ye");
  assert.equal(tr.fmt.turkishPercentDative(40), "a");
  assert.equal(tr.fmt.turkishPercentDative(60), "a");
  assert.equal(tr.fmt.turkishPercentDative(94), "e");
  assert.equal(tr.fmt.turkishPercentDative(58), "e");
});

test("all literal t() calls in migrated HQ files exist in English", () => {
  const files = ["chrome.js", "nav.js", "tree.js", "agentmenu.js", "voice.js", "spotify.js", "main.js", "boards.js", "usage.js", "panels.js", "skills.js", "floor.js", "ops.js", "opsview.js", "save.js", "spaceops.js", "data.js", "git.js", "treehelpers.js", "update.js", "asks.js"];
  const keys = files.flatMap((file) => [...fs.readFileSync(path.join(root, "mods/hq", file), "utf8").matchAll(/\bt\("([^"]+)"/g)].map((m) => m[1]));
  for (const key of keys) assert.ok(key in en.strings, `missing English translation: ${key}`);
});

test("org role labels translate while model roles stay language neutral", () => {
  assert.equal(translate(en, en, "org.role.lead"), "Lead");
  assert.equal(translate(tr, en, "org.role.lead"), "Şef");
  assert.equal(translate(en, en, "org.role.helper"), "Assistant");
  assert.equal(translate(tr, en, "org.role.helper"), "Yardımcı");
  assert.equal(translate(en, en, "org.shared"), "Lounge");
  assert.equal(translate(tr, en, "org.shared"), "Ortak Alan");
  assert.equal(translate(en, en, "org.people", { n: 1 }), "1 person");
  assert.equal(translate(en, en, "org.people", { n: 2 }), "2 people");
});

test("locale modules export valid picker metadata and strings", () => {
  const codes = locales.default.map(({ code }) => code);
  assert.ok(codes.includes("en") && codes.includes("tr"));
  for (const locale of locales.default) {
    assert.ok(locale.code && locale.name && locale.native);
    assert.equal(typeof locale.strings, "object");
  }
});

 test.after(() => fs.rmSync(tmp, { recursive: true, force: true }));
