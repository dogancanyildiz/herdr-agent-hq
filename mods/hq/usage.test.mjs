// The usage board on the test double: its sentence, the limit list, the chart's choice, resets entered and claimed.
import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { registerHooks } from "node:module";

const stubs = { herdr: "herdr.mjs", "gpui-kit": "gpui.mjs", "gpui-base": "gpui.mjs" };
registerHooks({ resolve: (spec, ctx, next) => stubs[spec] ? { url: new URL(`./test-stubs/${stubs[spec]}`, import.meta.url).href, shortCircuit: true } : next(spec, ctx) });
const H = (globalThis.__herdr = { shared: {}, spaces: [], agents: [], terminals: [], settings: { zoom: 1 }, calls: [] });
const { default: Usage } = await import("./usage.js");
const { default: Data } = await import("./data.js");
const { FIXTURES } = await import("./fixtures.js");
const { walk, div } = await import("./test-stubs/gpui.mjs");
globalThis.window = { paint_path: () => div() };

const DAY = 864e5, HOUR = 36e5, cx = { notify() {} };
const words = (tree) => [...walk(tree)].flatMap((n) => n.kids).filter((k) => typeof k === "string" || typeof k === "number").map(String);
const byId = (tree, id) => [...walk(tree)].find((n) => n.props.id === id);
const press = (board, id) => { const n = byId(board.render(), id); assert.ok(n, `no ${id}`); n.handlers.on_click[0]({}, cx); };
const KEYS = ["hq.quota", "hq.tokens", "hq.quotaLog", "hq.resetCredits"];
const open = (data = {}) => { H.shared = { "hq.lang": "en", ...Object.fromEntries(KEYS.map((k) => [k, FIXTURES[k]])), ...data }; const b = new Usage(); b.init(); return b; };
const quota = (...limits) => ({ at: Date.now(), providers: [{ id: "claude", name: "Claude Code", ok: true, limits: limits.map((l) => ({ id: "weekly", duration_ms: 7 * DAY, resets_at: Date.now() + 3.5 * DAY, ...l })) }] });

beforeEach(() => { H.calls = []; });

test("sample data draws in both languages, every text translated, every id once", () => {
  for (const lang of ["en", "tr"]) {
    const board = open({ "hq.lang": lang }); board.form = { provider: "claude", kind: "weekly", count: 1, days: 30 };
    const tree = board.render(), ids = [...walk(tree)].map((n) => n.props.id).filter(Boolean);
    for (const word of words(tree)) assert.ok(!/^(usage|limits|credits|resets|save|boards|quota)\.|\{\w+\}|undefined|NaN/.test(word), `${lang}: ${word}`);
    assert.equal(new Set(ids).size, ids.length);
  }
});

test("missing and failed data say so, and one source does not hide the other", () => {
  assert.deepEqual(words(open({ "hq.quota": null, "hq.tokens": null }).render()), ["No quota or token data"]);
  assert.equal(words(open({ "hq.quota": { error: "boom" } }).render())[0], "boom");
  assert.ok(words(open({ "hq.tokens": { error: "no logs" } }).render()).includes("no logs"));
});

test("the sentence follows the riskiest limit", () => {
  const said = (...limits) => words(open({ "hq.quota": quota(...limits) }).render())[0];
  assert.equal(words(open().render())[0], "Claude · Fable · week won't last: 119% at this pace.");
  assert.equal(said({ used: 47 }), "Claude · week will only just last: 94% at this pace.");
  assert.equal(said({ used: 20 }), "Every limit will last.");
  assert.match(said({ used: 100 }, { id: "weekly_model", scope: "Fable", used: 80 }), /^Claude · week is used up; it resets /);
});

test("the chart shows the riskiest limit until another is clicked", () => {
  const board = open(), title = () => words(board.render()).find((w) => /: (runs out|enough|only just)/.test(w));
  assert.match(title(), /^Claude · Fable · week: runs out /);
  press(board, "limit-codex:weekly:");
  assert.equal(title(), "Codex · week: enough");
});

test("the forecast leaves out the quiet hours once they are set", () => {
  const board = open({ "hq.quota": quota({ used: 40 }) });
  press(board, "usage-quiet");
  assert.deepEqual(H.shared["hq.quietHours"], { from: 0, to: 8 });
  for (let i = 0; i < 4; i += 1) press(board, "usage-quiet");
  assert.equal(H.shared["hq.quietHours"], null);
});

test("a reset is entered, spent, and nothing is written in sample mode", () => {
  const board = open({ "hq.resetCredits": [], "hq.quotaLog": null });
  press(board, "credit-add"); press(board, "credit-kind-model"); press(board, "credit-more"); press(board, "credit-week-on"); press(board, "credit-save");
  const [c] = H.shared["hq.resetCredits"];
  assert.deepEqual([c.provider, c.kind, c.count], ["claude", "model", 2]);
  assert.ok(c.expires > Date.now() + 36 * DAY && c.expires < Date.now() + 38 * DAY);
  press(board, `credit-use-${c.id}`);
  assert.equal(H.shared["hq.resetCredits"][0].count, 1); assert.equal(H.shared["hq.quotaLog"].events[0].by, "me");
  const demo = open({ "hq.demo": true, "hq.resetCredits": [] });
  press(demo, "credit-use-sample");
  assert.deepEqual(H.shared["hq.resetCredits"], []);
});

test("an unclaimed early reset asks whose it was", () => {
  const board = open();
  press(board, "reset-all-1");
  assert.equal(H.shared["hq.quotaLog"].events[1].by, "all"); assert.equal(H.shared["hq.resetCredits"][0].count, 2);
  assert.equal(byId(board.render(), "reset-all-1"), undefined);
});

test("the collector keeps the history, warns once about a lapsing reset and stays out of sample mode", () => {
  const soon = { id: "s", provider: "claude", kind: "weekly", count: 1, expires: Date.now() + 2 * DAY };
  open({ "hq.quotaLog": null, "hq.resetCredits": [soon] });
  const track = (used, at) => Data.prototype.trackLimits.call({}, { ...quota({ used }), at });
  track(81, Date.now() - HOUR); track(0, Date.now());
  assert.equal(H.shared["hq.quotaLog"].events[0].type, "reset");
  assert.equal(H.calls.filter(([name]) => name === "notify").length, 1);
  H.shared["hq.demo"] = true; H.calls = [];
  track(50, Date.now() + HOUR);
  assert.deepEqual(H.calls, []);
});

test("sample mode saves no claim", () => {
  const board = open({ "hq.demo": true, "hq.quotaLog": null });
  board.change(() => ({ credits: [], log: {} }));
  assert.equal(H.shared["hq.quotaLog"], null);
});
