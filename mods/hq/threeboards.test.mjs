// The savings, Skillshare and Ops boards drawn on the test double: sample, empty and failed data, and the sentence on top.
import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { registerHooks } from "node:module";

const stubs = { herdr: "herdr.mjs", "gpui-kit": "gpui.mjs", "gpui-base": "gpui.mjs" };
registerHooks({ resolve: (spec, ctx, next) => stubs[spec] ? { url: new URL(`./test-stubs/${stubs[spec]}`, import.meta.url).href, shortCircuit: true } : next(spec, ctx) });
const H = (globalThis.__herdr = { shared: {}, spaces: [], agents: [], terminals: [], settings: { zoom: 1 }, calls: [] });
const { default: Save } = await import("./save.js");
const { default: Skills } = await import("./skills.js");
const { default: Ops } = await import("./ops.js");
const { bindOrg } = await import("./org.js");
const { FIXTURES } = await import("./fixtures.js");
const { default: en } = await import("./i18n/en.js");
const { walk, div } = await import("./test-stubs/gpui.mjs");
globalThis.window = { paint_path: () => div() };
const herdr = await import("./test-stubs/herdr.mjs");
bindOrg({ shared: herdr.shared, spaces: herdr.spaces, agents: herdr.agents, terminals: herdr.terminals });

const words = (tree) => [...walk(tree)].flatMap((n) => n.kids).filter((k) => typeof k === "string" || typeof k === "number").map(String);
const byId = (tree, id) => [...walk(tree)].find((n) => n.props.id === id);
const draw = (Board, data) => { H.shared = { "hq.lang": "en", ...data }; const b = new Board(); b.init?.(); return b.render(); };
const rtk = FIXTURES["hq.rtk"], ctx = FIXTURES["hq.ctx"], skills = FIXTURES["hq.skills"], ops = FIXTURES["hq.ops"];
const full = [{ agent: "Codex", rtk: "full", ponytail: "full", ctx: "full" }];
const ALL = { "hq.rtk": rtk, "hq.ctx": ctx, "hq.skills": skills, "hq.ops": ops };

beforeEach(() => { H.calls = []; H.agents = []; H.terminals = []; });

test("sample data draws in both languages with every text translated and every id once", () => {
  for (const lang of ["en", "tr"]) for (const Board of [Save, Skills, Ops]) {
    const tree = draw(Board, { ...ALL, "hq.lang": lang });
    for (const word of words(tree)) assert.ok(!/^(save|setup|skills|panels|ops|status)\.|\{\w+\}|undefined|NaN/.test(word), `${Board.name} ${lang}: ${word}`);
    const ids = [...walk(tree)].map((n) => n.props.id).filter(Boolean);
    assert.equal(new Set(ids).size, ids.length);
  }
});

test("no data and failed data each say so", () => {
  assert.deepEqual(words(draw(Save, {})), ["No rtk data"]);
  assert.deepEqual(words(draw(Save, { "hq.rtk": { error: "rtk not installed" }, "hq.ctx": { error: "x" } })), ["rtk not installed"]);
  assert.deepEqual(words(draw(Skills, {})), ["No Skillshare data"]);
  assert.deepEqual(words(draw(Skills, { "hq.skills": { error: "boom" } })), ["Skillshare: boom"]);
  assert.deepEqual(words(draw(Ops, {})), ["No Ops data"]);
  assert.deepEqual(words(draw(Ops, { "hq.ops": { error: "boom" } })), ["OPS: boom"]);
});

test("empty lists draw short sentences, not blank boxes", () => {
  const saved = words(draw(Save, { "hq.rtk": { at: rtk.at, summary: {} }, "hq.ctx": { at: ctx.at, summary: {}, daily: [], tools: [] } }));
  assert.equal(saved.filter((w) => w === "No daily series").length, 2);
  const shared = words(draw(Skills, { "hq.skills": { at: skills.at } }));
  for (const said of ["No targets yet.", "No agents read", "No context estimate", "The library is empty", "No events today"]) assert.ok(shared.includes(said), said);
  const quiet = words(draw(Ops, { "hq.ops": { at: ops.at, machines: [], alerts: [], jobs: [] } }));
  for (const said of ["No machines read yet.", "No scheduled jobs in the next 24 hours", "No agents on duty."]) assert.ok(quiet.includes(said), said);
  assert.ok(words(draw(Ops, { "hq.ops": { at: ops.at } })).includes("Scheduled jobs have not been collected yet"));
});

test("savings: incomplete setup is in the sentence and leads to Skillshare; without gaps there is no notice", () => {
  const tree = draw(Save, ALL);
  assert.equal(words(tree)[0], "2.93M tokens and 41.7 MB kept out of context, but setup is incomplete on 2 agents.");
  assert.ok(words(tree).includes("Cursor: ponytail partial, context-mode missing · Antigravity: ponytail partial"));
  byId(tree, "save-skills").handlers.on_click[0]();
  assert.deepEqual(H.calls.at(-1), ["run", "layout.select", { stack: "stage", child: "skills" }]);
  const good = draw(Save, { ...ALL, "hq.rtk": { ...rtk, coverage: full } });
  assert.equal(words(good)[0], "2.93M tokens and 41.7 MB kept out of context.");
  assert.equal(byId(good, "save-skills"), undefined);
});

test("savings: one source failing leaves the other's number and names the failure in its box", () => {
  const said = words(draw(Save, { "hq.rtk": { error: "rtk not installed" }, "hq.ctx": ctx }));
  assert.equal(said[0], "41.7 MB kept out of context.");
  assert.ok(said.includes("rtk not installed"));
});

test("savings: 30 columns, a label every seventh day, the last one is today", () => {
  const said = words(draw(Save, { "hq.rtk": rtk }));
  assert.equal([...walk(draw(Save, { "hq.rtk": rtk }))].filter((n) => /^save-rtk-\d+$/.test(n.props.id)).length, 30);
  assert.deepEqual(said.filter((w) => /^(Nov \d+|today)$/.test(w)), ["Nov 1", "Nov 8", "Nov 15", "Nov 22", "today"]);
});

test("Skillshare: the sentence tells unsynced targets, and only missing pieces are marked", () => {
  const good = words(draw(Skills, ALL));
  assert.equal(good[0], "13 targets are all in sync.");
  assert.ok(good.includes("● 13 in sync") && good.includes("context-mode") && good.includes("✕ missing") && good.includes("◐ partial"));
  const targets = skills.targets.map((x, i) => (i < 2 ? { ...x, synced: false } : x));
  const bad = words(draw(Skills, { "hq.skills": { ...skills, targets } }));
  assert.equal(bad[0], "2 targets out of sync.");
  assert.ok(bad.includes("claude · out of sync") && bad.includes("● 2 out of sync"));
  assert.ok(!bad.includes("context-mode"), "no context-mode column without its data");
});

test("Skillshare: both actions stay with and without a new version", async () => {
  for (const version of [skills.version, { cli: "0.35.0", latest: "0.35.0" }]) {
    const tree = draw(Skills, { "hq.skills": { ...skills, version } });
    assert.equal(words(tree).includes("New version"), version.cli !== version.latest);
    assert.ok(byId(tree, "skills-sync"));
    byId(tree, "skills-dash").handlers.on_click[0]();
    assert.deepEqual(H.calls.at(-1).slice(0, 3), ["exec", "skillshare", ["ui", "start", "--app", "-g"]]);
  }
  H.shared = { "hq.lang": "en", "hq.skills": skills };
  const board = new Skills(); board.init();
  let work; const cx = { notify() {}, spawn: (f) => { work = f(cx); } };
  const press = () => byId(board.render(), "skills-sync").handlers.on_click[0]({}, cx);
  H.calls = [];
  press();
  assert.ok(words(board.render()).includes("Syncing…"));
  press();
  await work;
  assert.deepEqual(H.calls.filter(([name]) => name === "exec").map((c) => c.slice(1, 3)), [["skillshare", ["sync", "-g"]]], "a second press while syncing starts nothing");
  assert.ok(words(board.render()).includes("Sync"));
});

test("Ops: the sentence names the worst alert, a past outage, or good news", () => {
  assert.equal(words(draw(Ops, ALL))[0], "build-01: disk almost full, 81% (threshold 80%).");
  const calm = { ...ops, alerts: [] };
  assert.equal(words(draw(Ops, { "hq.ops": calm }))[0], "2 machines are up, no outage in the last 24 hours.");
  const [mac, build] = ops.machines;
  const fell = words(draw(Ops, { "hq.ops": { ...calm, machines: [mac, { ...build, history: ["ok", "down", "ok"] }] } }));
  assert.equal(fell[0], "2 machines are up, but there was an outage in the last 24 hours: build-01.");
  assert.ok(fell.includes("outage"));
  const gone = { ...build, online: false, cpu: null, mem: null, disk: null, facts: [["status", "offline"]], history: ["down"] };
  const lost = words(draw(Ops, { "hq.ops": { ...ops, machines: [mac, gone], alerts: [{ machine: "build-01", level: "warn", code: "machineUnreachable" }] } }));
  assert.equal(lost[0], "build-01: unreachable.");
});

test("Ops: agents on duty come from the Ops space with their role", () => {
  H.agents = [{ address: "a", app: "Codex", status: "working", space_name: "Ops", tab_name: "tab" }, { address: "b", app: "Claude Code", status: "idle", space_name: "Other" }];
  H.terminals = [{ address: "a", labels: { "org.role": "monitor" } }];
  const said = words(draw(Ops, ALL));
  assert.ok(said.includes("Monitor") && said.includes("Codex") && !said.includes("Claude Code"));
});

test("keys built from data marks exist", () => {
  assert.ok(["ok", "warning", "outage", "gap"].every((v) => en.strings[`ops.day.${v}`]) && ["partial", "none"].every((v) => en.strings[`setup.${v}`]));
});
