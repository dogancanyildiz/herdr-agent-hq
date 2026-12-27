// Light/dark switching edits the person's settings.json: nothing else in it may change, and a broken file is left alone.
import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { registerHooks } from "node:module";

const stubs = { herdr: "herdr.mjs", "gpui-kit": "gpui.mjs", "gpui-base": "gpui.mjs" };
registerHooks({ resolve: (spec, ctx, next) => stubs[spec] ? { url: new URL(`./test-stubs/${stubs[spec]}`, import.meta.url).href, shortCircuit: true } : next(spec, ctx) });
const H = (globalThis.__herdr = { shared: {}, spaces: [], agents: [], terminals: [], settings: { zoom: 1 }, calls: [] });
const { withAppearance, withContrast, editSettings, setMode, pickTheme, syncContrast } = await import("./appearance.js");
const { ThemeMenu } = await import("./thememenu.js");
const { walk } = await import("./test-stubs/gpui.mjs");

let file;
beforeEach(() => {
  file = '{"zoom":1.1,"minimum_contrast":1}';
  Object.assign(H, { shared: { "hq.lang": "en" }, calls: [], appHome: "/h", settings: { zoom: 1, dark: true }, themes: [],
    readTextFile: async () => file, writeTextFile: async (_p, text, expected) => { if (expected !== file) throw new Error("stale"); file = text; } });
});
const cx = { notify() {}, stop_propagation() {}, spawn: (fn) => fn(cx) };
const settle = () => new Promise((r) => setImmediate(r));

test("withAppearance keeps every other key; null follows the system again", () => {
  assert.deepEqual(JSON.parse(withAppearance('{"zoom":1.1}', "light")), { zoom: 1.1, appearance: "light" });
  assert.deepEqual(JSON.parse(withAppearance('{"zoom":1.1,"appearance":"dark"}', null)), { zoom: 1.1 });
  assert.deepEqual(JSON.parse(withAppearance(null, "dark")), { appearance: "dark" });
  for (const bad of ["{ mid-edit", "[]", "3"]) assert.throws(() => withAppearance(bad, "light"));
});

test("withContrast raises it in light mode and puts the person's value back in dark", () => {
  const up = withContrast('{"minimum_contrast":1.6}', false, null);
  assert.equal(JSON.parse(up.text).minimum_contrast, 3);
  assert.deepEqual(up.was, { value: 1.6 });
  assert.equal(withContrast(up.text, false, up.was), null, "already raised");
  const back = withContrast(up.text, true, up.was);
  assert.equal(JSON.parse(back.text).minimum_contrast, 1.6);
  assert.equal(back.was, null);
  const none = withContrast("{}", false, null);
  assert.deepEqual(JSON.parse(withContrast(none.text, true, none.was).text), {}, "absent before, absent after");
});

test("withContrast leaves the person's own choices alone", () => {
  assert.equal(withContrast('{"minimum_contrast":4.5}', false, null), null);
  assert.equal(withContrast('{"minimum_contrast":1}', true, null), null);
  const kept = withContrast('{"minimum_contrast":7}', true, { value: 1 });
  assert.equal(JSON.parse(kept.text).minimum_contrast, 7, "changed while light: kept");
  assert.equal(kept.was, null);
});

test("editSettings reads again when another writer got in first, and never overwrites a broken file", async () => {
  let first = true;
  H.readTextFile = async () => { const seen = file; if (first) { first = false; file = '{"zoom":2}'; } return seen; };
  await editSettings((text) => withAppearance(text, "light"));
  assert.deepEqual(JSON.parse(file), { zoom: 2, appearance: "light" });
  H.readTextFile = async () => file; file = "{ mid-edit";
  await assert.rejects(editSettings((text) => withAppearance(text, "dark")));
  assert.equal(file, "{ mid-edit");
});

test("a failed switch says so", async () => {
  file = "{ mid-edit";
  await setMode("light");
  assert.equal(H.calls.find((c) => c[0] === "notify")?.[1].level, "error");
});

test("syncContrast there and back leaves settings.json as it was", async () => {
  H.settings.dark = false; await syncContrast();
  assert.equal(JSON.parse(file).minimum_contrast, 3);
  assert.deepEqual(H.shared["hq.contrastWas"], { value: 1 });
  H.settings.dark = true; await syncContrast();
  assert.deepEqual(JSON.parse(file), { zoom: 1.1, minimum_contrast: 1 });
  assert.equal(H.shared["hq.contrastWas"], null);
});

test("a raise cut off between remembering and writing is finished later, and still comes back", async () => {
  H.settings.dark = false;
  const write = H.writeTextFile; let atWrite;
  H.writeTextFile = async () => { atWrite = H.shared["hq.contrastWas"]; throw new Error("cut"); };
  assert.equal(await syncContrast(), false);
  assert.deepEqual(atWrite, { value: 1 }, "remembered before the write");
  H.writeTextFile = write;
  assert.equal(await syncContrast(), true);
  assert.equal(JSON.parse(file).minimum_contrast, 3);
  H.settings.dark = true; await syncContrast();
  assert.equal(JSON.parse(file).minimum_contrast, 1);
});

test("a value lowered by hand while light stays", () => {
  assert.equal(withContrast('{"minimum_contrast":2}', false, { value: 1 }), null);
});

test("the top bar syncs on a switch, one at a time, and tries a failed sync again", async () => {
  const { default: Nav } = await import("./nav.js");
  const ticks = [], navCx = { notify() {}, spawn: (fn) => { fn(navCx); }, timer: { every: (ms, fn) => { if (ms === 1000) ticks.push(fn); }, after() {} } };
  const nav = new Nav(); H.shared["hq.langPromptDismissed"] = true;
  nav.init({}, navCx);
  const tick = async () => { ticks[0](navCx); await settle(); };
  H.settings.dark = false; await tick();
  assert.equal(JSON.parse(file).minimum_contrast, 3);
  const good = file; file = "{ mid-edit"; H.settings.dark = true; await tick(); await tick();
  assert.equal(H.calls.filter((c) => c[0] === "notify").length, 1, "one notice, not one a second");
  file = good; nav.contrastRetry = 0; await tick();
  assert.equal(JSON.parse(file).minimum_contrast, 1);
  const write = H.writeTextFile; let release; H.settings.dark = false;
  H.writeTextFile = async (...a) => { await new Promise((r) => { release = r; }); return write(...a); };
  await tick(); H.settings.dark = true; await tick();
  H.writeTextFile = write; release(); await settle(); await tick();
  assert.equal(JSON.parse(file).minimum_contrast, 1, "dark again after a quick there and back");
});

test("picking a theme of the other lightness switches the mode; one of the same does not touch settings", async () => {
  await pickTheme({ id: "agent-hq-macchiato", light: false });
  assert.equal(JSON.parse(file).appearance, undefined);
  await pickTheme({ id: "agent-hq-paper", light: true });
  assert.equal(JSON.parse(file).appearance, "light");
  assert.deepEqual(H.calls.filter((c) => c[0] === "run").map((c) => c[2].name), ["agent-hq-macchiato", "agent-hq-paper"]);
});

test("the menu lists only installed themes, and Follow the Mac clears the choice", async () => {
  file = '{"appearance":"dark"}';
  H.themes = [{ name: "agent-hq-night", light: false, colors: {} }, { name: "agent-hq-ice", light: true, colors: {} }, { name: "win98", light: true, colors: {} }];
  const menu = new ThemeMenu(); menu.init({}, cx); await settle();
  const nodes = [...walk(menu.render())], ids = nodes.map((n) => n.props.id).filter(Boolean);
  assert.deepEqual(ids.filter((i) => i.startsWith("theme-agent")), ["theme-agent-hq-ice", "theme-agent-hq-night"]);
  nodes.find((n) => n.props.id === "theme-system").handlers.on_click[0]({}, cx); await settle();
  assert.deepEqual(JSON.parse(file), {});
});
