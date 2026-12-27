import { test } from "node:test";
import assert from "node:assert/strict";
import { registerHooks } from "node:module";

const stubs = { herdr: "herdr.mjs", "gpui-kit": "gpui.mjs", "gpui-base": "gpui.mjs" };
registerHooks({ resolve: (spec, ctx, next) => stubs[spec] ? { url: new URL(`./test-stubs/${stubs[spec]}`, import.meta.url).href, shortCircuit: true } : next(spec, ctx) });
const H = (globalThis.__herdr = { shared: {}, spaces: [], agents: [], terminals: [], settings: { zoom: 1 }, calls: [] });
const { columnScale, columns, corner, hexagon, runsOutAt, runway } = await import("./figures.js");
const { upper } = await import("./i18n/index.js");
const { walk, div } = await import("./test-stubs/gpui.mjs");
globalThis.window = { paint_path: () => div() };
const words = (tree) => [...walk(tree)].flatMap((n) => n.kids ?? []).filter((k) => typeof k === "string");

test("a limit runs out where the pace line meets it, and never when it lasts", () => {
  assert.equal(runsOutAt({ used: 50, elapsed: 50, forecast: 100 }), null);
  assert.equal(runsOutAt({ used: 80, elapsed: 50, forecast: 160 }), 62.5);
  assert.equal(runsOutAt({ used: 100, elapsed: 70, forecast: 143 }), 70);
  assert.equal(runsOutAt({ used: 40, elapsed: 50, forecast: null }), null);
});

test("columns: bars from zero, the average and the highest are named", () => {
  assert.deepEqual(columnScale([2, 4, 0]), { max: 4, peak: 1, average: 2, heights: [50, 100, 0] });
  assert.deepEqual(columnScale([0, 0]).heights, [0, 0]);
  const said = words(columns({ id: "c", values: [2, 4, 3], names: ["Mon", "Tue", "Wed"], format: (v) => `${v}M`, average: "average" }));
  assert.ok(said.includes("average") && said.includes("3M") && said.includes("4M") && !said.includes("2M"));
  columns({ id: "c", values: [], names: [], format: String, average: "average" });
});

test("runway says limit, now and end; the empty part only when it runs out", () => {
  const w = { limit: "limit", now: "now 80%", end: "out Tuesday", gone: "used up" };
  assert.ok(words(runway({ used: 80, elapsed: 50, forecast: 160, words: w, color: "#fff" })).includes("used up"));
  assert.ok(!words(runway({ used: 20, elapsed: 50, forecast: 40, words: w, color: "#fff" })).includes("used up"));
});

test("the hexagon's corners go clockwise from the upper left; a missing value does not break it", () => {
  const at = (i) => corner(0, 0, 10, i).map((v) => Math.round(v));
  assert.deepEqual([at(0), at(1), at(2), at(3), at(4), at(5)], [[-5, -9], [5, -9], [10, 0], [5, 9], [-5, 9], [-10, 0]]);
  hexagon([10, null, 100, undefined, 0, 50]);
});

test("Turkish capitals keep their dots", () => {
  H.shared["hq.lang"] = "tr"; assert.equal(upper("birikimli ılık"), "BİRİKİMLİ ILIK");
  H.shared["hq.lang"] = "en"; assert.equal(upper("limits"), "LIMITS");
});
