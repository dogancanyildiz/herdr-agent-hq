// Colours come from Herdr's live theme; the six shipped themes stay readable on every background.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { registerHooks } from "node:module";
import { contrast, readable } from "./colors.js";

const stubs = { herdr: "herdr.mjs", "gpui-kit": "gpui.mjs", "gpui-base": "gpui.mjs" };
registerHooks({ resolve: (spec, ctx, next) => stubs[spec] ? { url: new URL(`./test-stubs/${stubs[spec]}`, import.meta.url).href, shortCircuit: true } : next(spec, ctx) });
const H = (globalThis.__herdr = { shared: {}, spaces: [], agents: [], terminals: [], settings: { zoom: 1 }, calls: [] });
const { P, SERIES, STATUS, ink, tint } = await import("./kit.js");

const root = new URL("../../", import.meta.url);
const read = (path) => JSON.parse(fs.readFileSync(new URL(path, root), "utf8"));
const NAMES = ["night", "macchiato", "emerald", "ice", "paper", "white"].map((n) => `agent-hq-${n}`);
const themeOf = (name) => { const f = read(`themes/${name}.json`); return { ...f.colors, background: f.background, foreground: f.foreground, ...Object.fromEntries(f.ansi.map((c, i) => [`ansi${i}`, c])) }; };
const use = async (name) => { H.theme = themeOf(name); await Promise.resolve(); await Promise.resolve(); };

test("readable moves a colour only as far as its background needs", () => {
  assert.ok(contrast("#ffffff", "#000000") > 20.9);
  assert.equal(readable("#ffffff", "#0b0e14"), "#ffffff");
  for (const [color, bg] of [["#5a6673", "#0b0e14"], ["#ffb454", "#ffffff"], ["#888888", "#808080"]]) assert.ok(contrast(readable(color, bg), bg) >= 4.5, `${color} on ${bg}`);
  assert.equal(readable("not a colour", "#ffffff"), "#000000");
});

test("P, SERIES and STATUS follow a theme change", async () => {
  await use("agent-hq-night");
  const before = [P.bg, SERIES[1], STATUS.working];
  await use("agent-hq-ice");
  assert.notDeepEqual([P.bg, SERIES[1], STATUS.working], before);
  assert.equal(P.bg, themeOf("agent-hq-ice").canvas);
  assert.equal(SERIES.length, 6);
  assert.equal(SERIES[1], P.peach);
  assert.equal(SERIES.map((c) => c).length, 6);
});

test("one draw reads the theme once", async () => {
  await use("agent-hq-night");
  H.themeReads = 0;
  for (let i = 0; i < 50; i += 1) P.fg;
  assert.equal(H.themeReads, 1);
});

test("ink maps the stock department colours to the theme and keeps a chosen one readable", async () => {
  await use("agent-hq-ice");
  assert.equal(ink("#d2a6ff"), P.mauve);
  assert.equal(ink("#AAD94C"), P.green);
  for (const own of ["#f5c2e7", "#fff", "nonsense", null]) for (const bg of [P.bg, P.chrome, P.panel, P.raised]) assert.ok(contrast(ink(own), bg) >= 4.5, `${own} on ${bg}`);
  assert.equal(tint("#112233", "44"), "#11223344");
});

test("every shipped theme is readable on all four backgrounds", () => {
  for (const name of NAMES) {
    const c = themeOf(name);
    for (const key of ["foreground", "muted", "dim", "accent", "working", "done", "blocked", "ansi3", "ansi5", "ansi9", "ansi13", "ansi14"])
      for (const bg of ["canvas", "chrome", "surface", "raised"]) assert.ok(contrast(c[key], c[bg]) >= 4.5, `${name}: ${key} on ${bg} is ${contrast(c[key], c[bg]).toFixed(2)}`);
    assert.ok(contrast(c.accent_foreground, c.accent) >= 4.5, `${name}: accent_foreground`);
    assert.equal(read(`themes/${name}.json`).ansi.length, 16);
  }
});

test("the layout names a light and a dark theme and carries no fixed colours", () => {
  const layout = read("layouts/agent-hq.json");
  assert.deepEqual(layout.theme, { light: "agent-hq-ice", dark: "agent-hq-night" });
  for (const n of Object.values(layout.theme)) assert.ok(NAMES.includes(n));
  assert.equal(layout.colors, undefined);
  assert.deepEqual(JSON.stringify(layout).match(/#[0-9a-f]{6}\b/gi) ?? [], []);
});
