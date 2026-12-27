// The TODAY board on the test double: what it calls green, red, queued or stale.
import { test } from "node:test";
import assert from "node:assert/strict";
import { registerHooks } from "node:module";

const stubs = { herdr: "herdr.mjs", "gpui-kit": "gpui.mjs", "gpui-base": "gpui.mjs" };
registerHooks({ resolve: (spec, ctx, next) => stubs[spec] ? { url: new URL(`./test-stubs/${stubs[spec]}`, import.meta.url).href, shortCircuit: true } : next(spec, ctx) });
const H = (globalThis.__herdr = { shared: {}, spaces: [], agents: [], terminals: [], settings: { zoom: 1 }, calls: [] });
const { default: Today, pipeline, queueState, waitedToday } = await import("./today.js");
const { parseFacts, factState } = await import("./opsview.js");
const { walk } = await import("./test-stubs/gpui.mjs");
const cx = () => ({ notify() {}, sleep: async () => {}, spawn: (fn) => { fn(cx()); }, timer: { every() {} } });
const words = (tree) => [...walk(tree)].flatMap((n) => n.kids ?? []).filter((k) => typeof k === "string");

test("nothing is called green or quiet that could not be read", () => {
  const all = (repos, orbit) => { H.agents = []; H.shared = { "hq.lang": "en", "hq.today": { at: Date.now(), repos, runners: [] }, "hq.orbit": orbit }; const v = new Today(); return words(v.render(cx())).join("|"); };
  const ok = { id: "a", name: "a", ci: { state: "ok" } };
  assert.match(all([ok], null), /Every CI is green/);
  assert.doesNotMatch(all([ok, { id: "b", name: "b", error: "unread" }], null), /Every CI/); assert.doesNotMatch(all([{ id: "b", name: "b", ci: null }], null), /Every CI/);
  assert.match(all([ok], { error: "auth" }), /Orbit refused the key/);
});

test("old GitHub numbers say so and lose their colour", () => {
  H.shared = { "hq.lang": "en", "hq.today": { at: Date.now() - 3600e3, repos: [{ id: "a", name: "a", ci: { state: "fail" } }], runners: [] } }; H.agents = [];
  const v = new Today(); const all = words(v.render(cx()));
  assert.ok(all.some((w) => /^stale, 1 h old$/.test(w))); assert.ok(!all.some((w) => /CI is red/.test(w)));
});

test("order of the pipeline, a runner's queue and today's wait", () => {
  const rows = pipeline([{ id: "a" }, { id: "b", ready: 1 }, { id: "c", ci: { state: "fail" } }, { id: "d" }], [{ id: "d", order: { unreleased: 9 } }]);
  assert.deepEqual(rows.map((r) => r.id), ["c", "b", "d", "a"]);
  const m = (state, queued, ago) => queueState({ list: [{ state }], queued, queued_since: 1 }, ago)?.key;
  assert.deepEqual([m("idle", 0, 1), m("idle", 1, 60e3), m("idle", 1, 3600e3), m("busy", 1, 3600e3), m("off", 1, 1)], [undefined, "today.queue", "today.queueStuck", "today.queue", "today.queueOff"]);
  const now = new Date(2026, 11, 27, 12).getTime();
  assert.equal(waitedToday({ days: { "2026-12-27": { a: { blocked: 2 }, b: { blocked: 3 } }, "2026-12-26": { a: { blocked: 9 } } } }, now), 5);
});

test("server facts: broken files are nothing, an old good result is stale, a failure stays a failure", () => {
  assert.deepEqual(["{", null, "[]", '{"items":[{"name":"x"},3]}'].map(parseFacts), [[], [], [], []]);
  const [f] = parseFacts('{"items":[{"name":"db","kind":"backup","ok":true,"at":"2026-12-27T00:00:00Z"}]}'), H1 = 3600e3;
  assert.deepEqual([f.at + H1, f.at + 27 * H1].map((now) => factState(f, now)), ["ok", "stale"]);
  assert.equal(factState({ ...f, ok: false }, f.at + 99 * H1), "bad");
  assert.deepEqual([20, 22].map((d) => factState({ ...f, expires: f.at + d * 24 * H1 }, f.at)), ["soon", "ok"]); assert.equal(factState({ ...f, expires: f.at }, f.at + 1), "bad");
});

for (const lang of ["en", "tr"]) test(`sample data draws every word in ${lang}`, () => {
  H.shared = { "hq.demo": true, "hq.lang": lang };
  const all = words(new Today().render(cx()));
  assert.deepEqual(all.filter((w) => /(today|measured)\.|\{|undefined|NaN|null/.test(w)), []);
  assert.ok(all.includes("runner-3") && all.includes("Post the launch story"));
});
