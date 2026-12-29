// Drives the real map through its own handlers, with Herdr and gpui replaced by test-stubs/.
import { test } from "node:test";
import assert from "node:assert/strict";
import { registerHooks } from "node:module";

const stubs = { herdr: "herdr.mjs", "gpui-kit": "gpui.mjs", "gpui-base": "gpui.mjs" };
registerHooks({ resolve: (spec, ctx, next) => stubs[spec] ? { url: new URL(`./test-stubs/${stubs[spec]}`, import.meta.url).href, shortCircuit: true } : next(spec, ctx) });
const H = (globalThis.__herdr = { shared: {}, spaces: [], agents: [], terminals: [], settings: { zoom: 1 }, calls: [] });
const { default: MapBoard } = await import("./map.js");
const { walk, div } = await import("./test-stubs/gpui.mjs");
globalThis.window = { paint_path: () => div() };

const S = "3ba735fd-e2cc-41e3-beaa-bb8552185aa1", MIN = 60e3;
let timers = [];
const cx = () => ({ notify() {}, stop_propagation() {}, sleep: async () => {}, focus_handle: () => ({ focus() {} }), timer: { every: (ms, fn) => timers.push({ ms, fn }), after() {} }, spawn: (fn) => { fn(cx()); } });
const settle = async () => { for (let i = 0; i < 12; i += 1) await new Promise((r) => setImmediate(r)); };
const byId = (tree, id) => [...walk(tree)].find((n) => n.props.id === id);
const words = (tree) => [...walk(tree)].flatMap((n) => n.kids).filter((k) => typeof k === "string");
const calls = (name) => H.calls.filter((c) => c[0] === name);
const screen = (active) => { H.layout = { id: "root", children: [{ id: "stage", type: "stack", active, children: [] }] }; };
const at = (x, y) => ({ position: { x, y }, pressed_button: "left" });
const K = (n) => `s${n}/tab${n}`;

function world({ status = ["working", "working", "working"], messages = [], zoom = 1, spaces = 3 } = {}) {
  timers = []; H.checking = false; H.window = null; H.props = {}; H.machines = []; H.hc = null; H.appHome = "/app"; H.settings = { zoom };
  H.shared = { "hq.lang": "en" }; H.calls = []; screen("map");
  H.spaces = Array.from({ length: spaces }, (_, i) => ({ id: `s${i + 1}`, name: `p${i + 1}`, folder: "/x", tabs: [] }));
  H.agents = H.spaces.map((s, i) => ({ address: `a${i + 1}`, space: s.id, space_name: s.name, app: "claude-code", status: status[i] ?? "working", since: Date.now() - 5 * MIN, tab: `tab${i + 1}`, title: "" }));
  H.terminals = H.agents.map((a) => ({ address: a.address, labels: { "revive.session": S } }));
  H.exec = (cmd, args) => (args?.[1]?.endsWith("talk.py") ? { code: 0, stdout: JSON.stringify({ at: Date.now(), messages: messages.map(([from, to, min, asks]) => ({ from, to, at: Date.now() - min * MIN, text: "SECRET words", asks: Boolean(asks) })), agents: {} }) } : { code: 0, stdout: "{}" });
}
const tick = async () => { for (const x of timers.filter((t) => t.ms === 1000)) x.fn(cx()); await settle(); };
async function make(o) { world(o); const m = new MapBoard(); m.init({}, cx()); m.render(cx()); await tick(); return { m, tree: m.render(cx()) }; }
const cellOf = (m, n) => { const { c, r } = m.at.get(K(n)); return `${c},${r}`; };
function drag(m, tree, id, dx, dy, drop = true) {
  byId(tree, id).handlers.on_mouse_down[0](at(100, 100), cx());
  const stage = byId(tree, "map");
  stage.handlers.on_window_mouse_move[0](at(100 + dx, 100 + dy), cx());
  const mid = m.render(cx()); // drawn while it is held
  if (drop) stage.handlers.on_window_mouse_up[0](at(100 + dx, 100 + dy), cx());
  return mid;
}

for (const zoom of [1, 1.5]) test(`a dragged card stands where it is dropped and stays there, at app zoom ${zoom}`, async () => {
  const { m, tree } = await make({ zoom }), from = m.at.get(K(1)), g = m.grid, to = from.c === 0 ? 1 : -1;
  const others = [2, 3].map((n) => cellOf(m, n));
  drag(m, tree, `map-card-${K(1)}`, to * (m.size.w / g.cols) * zoom, 0); m.render(cx());
  assert.equal(cellOf(m, 1), `${from.c + to},${from.r}`);
  if (!others.includes(cellOf(m, 1))) assert.deepEqual([2, 3].map((n) => cellOf(m, n)), others);
  const again = new MapBoard(); again.init({}, cx()); again.render(cx()); assert.equal(cellOf(again, 1), cellOf(m, 1));
});

test("the corner stretches a card over whole cells and back", async () => {
  const { m, tree } = await make(), g = m.grid, dy = m.size.h / g.rows;
  drag(m, tree, `map-size-${K(1)}`, 0, dy); let t = m.render(cx()); assert.equal(m.at.get(K(1)).h, 2);
  drag(m, t, `map-size-${K(1)}`, 0, -dy); m.render(cx()); assert.equal(m.at.get(K(1)).h, 1);
});

test("an open tab whose agent left keeps its place while another tab gets an agent", async () => {
  const { m } = await make(), was = H.shared["hq.map"].places[K(1)];
  H.spaces[0].tabs = [{ id: "tab1" }, { id: "tab9" }]; H.agents[0] = { ...H.agents[0], address: "a9", tab: "tab9" };
  m.render(cx()); await tick(); assert.deepEqual(H.shared["hq.map"].places[K(1)], was); assert.ok(H.shared["hq.map"].places["s1/tab9"]);
});

test("a drag begun on sample data is not saved over the real places", async () => {
  const { m, tree } = await make(), n = calls("setShared").length;
  drag(m, tree, `map-card-${K(1)}`, 300, 200, false); m.drag.demo = true;
  byId(tree, "map").handlers.on_window_mouse_up[0](at(400, 300), cx()); assert.equal(calls("setShared").length, n);
});

test("Esc during a drag, and a released button outside, write nothing", async () => {
  const { m, tree } = await make(), was = cellOf(m, 1), n = calls("setShared").length;
  drag(m, tree, `map-card-${K(1)}`, 300, 200, false); byId(tree, "map").handlers.on_key_down[0]({ key: "escape" }, cx()); byId(tree, "map").handlers.on_window_mouse_up[0](at(0, 0), cx());
  drag(m, tree, `map-card-${K(1)}`, 300, 200, false); byId(tree, "map").handlers.on_window_mouse_move[0]({ ...at(9, 9), pressed_button: null }, cx());
  m.render(cx()); assert.equal(cellOf(m, 1), was); assert.equal(calls("setShared").length, n);
});

test("a new project moves nobody; a deleted one is forgotten, but not while a machine is out of reach", async () => {
  const { m } = await make(), was = [1, 2, 3].map((n) => cellOf(m, n));
  H.spaces.push({ id: "s0", name: "new", folder: "/x", tabs: [] }); H.agents.unshift({ ...H.agents[0], address: "a0", space: "s0", space_name: "new", tab: "tab0" });
  m.render(cx()); assert.deepEqual([1, 2, 3].map((n) => cellOf(m, n)), was); await tick();
  assert.ok(H.shared["hq.map"].places["s0/tab0"]);
  H.spaces = H.spaces.filter((s) => s.id !== "s0"); H.agents = H.agents.filter((a) => a.space !== "s0");
  H.machines = [{ name: null, layout: "ready" }, { name: "far", layout: "connecting" }]; m.render(cx()); await tick(); assert.ok(H.shared["hq.map"].places["s0/tab0"]);
  H.machines = [{ name: null, layout: "ready" }]; m.render(cx()); await tick(); assert.equal(H.shared["hq.map"].places["s0/tab0"], undefined);
});

test("message text is drawn but never written to shared state", async () => {
  const { m, tree } = await make({ messages: [["a1", "a2", 3, true]] });
  assert.ok(words(tree).some((w) => w.includes("SECRET"))); assert.ok(byId(tree, `map-link-${K(1)}-${K(2)}`));
  await tick(); assert.ok(calls("setShared").length > 0); assert.ok(!JSON.stringify(H.shared).includes("SECRET") && !JSON.stringify(calls("setShared")).includes("SECRET"));
  assert.ok(m.talk);
});

test("nothing is read on another screen or behind a hidden window, and the logs not more than every 15 seconds", async () => {
  await make(); assert.equal(calls("exec").length, 1); await tick(); assert.equal(calls("exec").length, 1);
  for (const hide of [() => screen("usage"), () => { H.window = { visible: false }; }]) { world(); hide(); const m = new MapBoard(); m.init({}, cx()); await tick(); assert.equal(calls("exec").length, 0); }
});

test("a failed read keeps the old messages and says so", async () => {
  const { m } = await make({ messages: [["a1", "a2", 3]] });
  H.exec = () => ({ code: 1, stdout: "" }); m.talkAt = 0; await tick(); const tree = m.render(cx());
  assert.ok(byId(tree, `map-link-${K(1)}-${K(2)}`)); assert.ok(words(tree).some((w) => /could not be read/.test(w)));
});

test("a click shows one agent and dims the unrelated; Esc brings all back; a second quick click opens its tab", async () => {
  const { m, tree } = await make({ messages: [["a1", "a2", 3]] }), click = (t, n) => { byId(t, `map-card-${K(n)}`).handlers.on_mouse_down[0](at(5, 5), cx()); byId(t, "map").handlers.on_window_mouse_up[0](at(5, 5), cx()); };
  click(tree, 1); let t = m.render(cx());
  assert.deepEqual([1, 2, 3].map((n) => byId(t, `map-card-${K(n)}`).props.opacity), [undefined, undefined, 0.28]); assert.ok(byId(t, "map-send"));
  byId(t, "map").handlers.on_key_down[0]({ key: "escape" }, cx()); t = m.render(cx()); assert.equal(byId(t, "map-send"), undefined);
  m.last = null; click(t, 2); click(m.render(cx()), 2);
  assert.ok(calls("run").some((c) => c[1] === "agent.focus" && c[2].terminal === "a2"));
});

test("a plain message goes to the agent picked, unforced, and the field empties only once it is sent", async () => {
  const { m } = await make(); m.pick(K(1), cx()); let value = "merhaba"; m.inputs.set("a1", { value: () => value, set_value: (s) => { value = s; }, on() {} });
  const send = async () => { byId(m.render(cx()), "map-send").handlers.on_click[0]({}, cx()); await settle(); }, sent = () => calls("hc").filter((c) => c[1][0] === "send").map((c) => c[1]);
  H.hc = (a) => (a[0] === "read" ? { code: 0, stdout: "" } : { code: 1, stderr: "blocked" }); await send(); assert.equal(value, "merhaba"); assert.equal(m.notes.a1.key, "failed");
  H.hc = () => ({ code: 0, stdout: "" }); await send(); assert.equal(value, ""); assert.deepEqual(sent().at(-1), ["send", "--if", "working", "--", "a1", "merhaba"]);
});

test("the answer to a question never becomes a plain message once the agent works again", async () => {
  world({ status: ["idle"] }); H.hc = (a) => (a[0] === "read" ? { code: 0, stdout: "⏺ Keseyim mi?\n\n────────────\n❯ \n────────────\n  Opus" } : { code: 0 });
  const m = new MapBoard(); m.init({}, cx()); await settle();
  const yes = byId(m.render(cx()), "wait-yes-a1"); assert.ok(yes, "asked");
  H.agents[0].status = "working"; yes.handlers.on_click[0]({}, cx()); m.pick(K(1), cx()); m.render(cx()); yes.handlers.on_click[0]({}, cx()); await settle();
  assert.equal(calls("hc").filter((c) => c[1][0] === "send").length, 0);
});

test("N goes through everybody waiting, from the oldest", async () => {
  const { m } = await make({ status: ["blocked", "working", "blocked"] }), n = (tree) => byId(tree, "map").handlers.on_key_down[0]({ key: "n" }, cx());
  H.agents[2].since -= 60 * MIN; const seen = []; for (let i = 0; i < 3; i += 1) { n(m.render(cx())); seen.push(m.sel); }
  assert.deepEqual(seen, [K(3), K(1), K(3)]);
});

test("sample data: everybody placed, dragging stays out of the saved places", () => {
  world(); H.shared["hq.demo"] = true; const m = new MapBoard(); m.init({}, cx()); const tree = m.render(cx());
  assert.equal(m.at.size, m.model.nodes.length); assert.ok(m.model.links.some((l) => l.open)); assert.ok(m.model.nodes.some((n) => n.state === "stuck"));
  drag(m, tree, `map-card-${m.model.nodes[0].key}`, 300, 0); m.render(cx()); assert.equal(H.shared["hq.map"], undefined); assert.equal(H.calls.filter((c) => c[0] === "exec" || c[0] === "hc").length, 0);
});

test("a window too small for its cards still draws, and so does an empty one", async () => {
  const { m, tree } = await make({ spaces: 14 }); byId(tree, "map").handlers.on_size_change[0]({ width: 300, height: 200 }, cx()); m.render(cx()); assert.equal(m.at.size, 14);
  H.agents = []; H.terminals = []; assert.ok(words(m.render(cx())).includes("No agent is open."));
});

const ASK = "⏺ Keseyim mi?\n\n────────────\n❯ \n────────────\n  Opus";
async function writing(status, screen) {
  world({ status: [status] }); H.hc = (a) => (a[0] === "read" ? { code: 0, stdout: H.text } : { code: 0 }); H.text = screen;
  const m = new MapBoard(); m.init({}, cx()); await settle(); m.render(cx()); m.pick(K(1), cx());
  const box = { v: "" }; m.inputs.set("a1", { value: () => box.v, set_value: (s) => { box.v = s; }, on() {} }); m.render(cx());
  const enter = async () => { m.send(cx(), "a1"); await settle(); m.render(cx()); };
  return { m, box, enter, sent: () => calls("hc").filter((c) => c[1][0] === "send").map((c) => c[1]) };
}

test("a half-written answer is held once when the agent works again before Enter", async () => {
  const { m, box, enter, sent } = await writing("idle", ASK); box.v = "evet, sil";
  H.agents[0].status = "working"; H.agents[0].since += 1000; H.text = "working"; m.render(cx());
  await enter(); assert.equal(sent().length, 0); assert.equal(m.notes.a1.key, "moved"); assert.equal(box.v, "evet, sil");
  await enter(); assert.deepEqual(sent(), [["send", "--if", "working", "--", "a1", "evet, sil"]]);
});

test("a half-written message is held once when the agent asks something before Enter", async () => {
  const { m, box, enter, sent } = await writing("working", "working"); box.v = "yayınla";
  Object.assign(H.agents[0], { status: "blocked", since: H.agents[0].since + 1000 }); H.text = "Which name should it get?\n"; m.read(cx()); await settle(); m.render(cx());
  await enter(); assert.equal(sent().length, 0); assert.equal(m.notes.a1.key, "moved");
  await enter(); assert.equal(sent().length, 1); assert.ok(sent()[0].includes("--force"));
});

test("a plain message: one press sends once, a draft is shown first, a menu or a closed agent gets nothing", async () => {
  const { m, box, enter, sent } = await writing("working", "working"); box.v = "bir";
  m.send(cx(), "a1"); m.send(cx(), "a1"); await settle(); assert.equal(sent().length, 1);
  box.v = "iki"; H.text = ASK.replace("❯ ", "❯ taslak"); await enter(); assert.equal(sent().length, 1); assert.equal(m.notes.a1.key, "draftAgain"); await enter(); assert.equal(sent().length, 2);
  box.v = "2"; H.text = " Do you want to proceed?\n ❯ 1. Yes\n   2. No\n"; await enter(); assert.equal(m.notes.a1.key, "changed");
  H.agents = []; m.send(cx(), "a1"); await settle(); assert.equal(m.notes.a1.key, "gone"); assert.equal(sent().length, 2);
});

test("'sent' is not said under the next question", async () => {
  const { m, box, enter } = await writing("working", "working"); box.v = "bir"; await enter(); assert.equal(m.notes.a1.key, "sent");
  Object.assign(H.agents[0], { status: "blocked", since: H.agents[0].since + 1000 }); m.render(cx()); assert.equal(m.notes.a1, undefined);
});

test("the question of an earlier finish is not offered for a new one", async () => {
  const { m } = await writing("idle", ASK); m.sel = null; assert.ok(byId(m.render(cx()), "wait-yes-a1"));
  H.agents[0].since += 1000; assert.equal(byId(m.render(cx()), "wait-yes-a1"), undefined);
});

test("sample data sends no message and saves no place", async () => {
  world(); H.shared["hq.demo"] = true; const m = new MapBoard(); m.init({}, cx()); m.render(cx()); await tick();
  const n = m.model.nodes.find((x) => x.state === "working"); m.pick(n.key, cx()); m.inputs.set(n.address, { value: () => "merhaba", set_value() {}, on() {} }); m.render(cx());
  m.send(cx(), n.address); await settle(); await tick();
  assert.equal(m.notes[n.address].key, "demo"); assert.equal(H.shared["hq.map"], undefined); assert.equal(H.calls.filter((c) => c[0] === "hc" || c[0] === "exec").length, 0);
});

test("a list in an answer is no menu: a message and an answer go out; a real menu still stops them", async () => {
  const list = `⏺ Plan:\n\n  1. Testler\n  2. Belge\n\n${ASK}`;
  for (const status of ["working", "done", "idle"]) {
    const { box, enter, sent } = await writing(status, status === "working" ? `${list}\n  çalışıyor` : list.replace("Keseyim mi?", "Bitti.")); box.v = "devam";
    await enter(); assert.deepEqual(sent(), [["send", ...(status === "working" ? ["--if", "working"] : []), "--", "a1", "devam"]], status);
  }
  const { m, sent } = await writing("idle", list); byId(m.render(cx()), "wait-yes-a1").handlers.on_click[0]({}, cx()); await settle(); assert.equal(sent().length, 1);
  for (const menu of [" Pick\n ❯ 1. Yes\n   2. No\n", " Pick\n ❯ Yes\n   No\n Enter to select\n"]) { const w = await writing("idle", menu); w.box.v = "x"; await w.enter(); assert.equal(w.sent().length, 0, menu); }
});

test("an answer held as changed is held again when the agent works again meanwhile", async () => {
  const { m, box, enter, sent } = await writing("blocked", "Which name?\n"); await settle(); m.render(cx()); box.v = "ada";
  H.text = "Which colour?\n"; await enter(); assert.equal(m.notes.a1.key, "changed");
  Object.assign(H.agents[0], { status: "working", since: H.agents[0].since + 1000 }); m.render(cx());
  await enter(); assert.equal(sent().length, 0); assert.equal(m.notes.a1.key, "moved");
});

test("an answer is held when one question follows another; an emptied field holds nothing", async () => {
  const { m, box, enter, sent } = await writing("blocked", "Which name?\n"); await settle(); m.render(cx()); box.v = "ada";
  const next = async () => { H.agents[0].since += 1000; H.text += "Which colour?\n"; m.read(cx()); await settle(); m.render(cx()); };
  await next(); await enter(); assert.equal(sent().length, 0); assert.equal(m.notes.a1.key, "moved");
  await next(); box.v = ""; m.render(cx()); box.v = "mavi"; await enter(); assert.equal(sent().length, 1);
});
