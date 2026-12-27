// Drives the real Canvas view through its own handlers, with Herdr and gpui replaced by test-stubs/.
import { test } from "node:test";
import assert from "node:assert/strict";
import { registerHooks } from "node:module";

const stubs = { herdr: "herdr.mjs", "gpui-kit": "gpui.mjs", "gpui-base": "gpui.mjs" };
registerHooks({ resolve: (spec, ctx, next) => stubs[spec] ? { url: new URL(`./test-stubs/${stubs[spec]}`, import.meta.url).href, shortCircuit: true } : next(spec, ctx) });
const H = (globalThis.__herdr = { shared: {}, spaces: [], agents: [], terminals: [], settings: { zoom: 1 }, calls: [] });
const { default: Canvas } = await import("./canvas.js");
const { walk, div } = await import("./test-stubs/gpui.mjs");
globalThis.window = { paint_path: () => div() };

function world({ zoom = 1, status = "idle" } = {}) {
  H.spaces = [{ id: "sk", name: "kenet", folder: "/x/kenet", tabs: [] }, { id: "sp", name: "pafa", folder: "/x/pafa", tabs: [] }];
  H.agents = H.spaces.map((s, i) => ({ address: `a${i + 1}`, space: s.id, space_name: s.name, app: "claude-code", status, tab_name: "Claude", tab: null }));
  H.terminals = H.agents.map((a) => ({ address: a.address, labels: {} }));
  H.shared = {}; H.settings = { zoom }; H.calls = []; H.machines = []; H.hc = undefined; H.window = undefined;
  screen("canvas");
}
const screen = (active) => { H.layout = { id: "root", children: [{ id: "stage", type: "stack", active, children: [] }] }; };
const calls = (name) => H.calls.filter((c) => c[0] === name);
const settle = async () => { for (let i = 0; i < 5; i += 1) await new Promise((r) => setImmediate(r)); };
const cx = () => ({ notify() {}, stop_propagation() {}, focus_handle: () => ({ focus() {} }), timer: { every() {}, after: (_ms, fn) => later.push(fn) }, spawn: (fn) => { fn(cx()); } });
let later = [];
const byId = (tree, id) => [...walk(tree)].find((n) => n.props.id === id);
const make = () => { const c = new Canvas(); c.init({}, cx()); return { c, tree: c.render(cx()) }; };
const at = (x, y) => ({ position: { x, y }, local_position: { x, y }, pressed_button: "left", button: "left" });
function drag(c, tree, id, dx, dy) {
  byId(tree, id).handlers.on_mouse_down[0](at(100, 100), cx());
  const stage = byId(tree, "canvas");
  stage.handlers.on_window_mouse_move[0](at(100 + dx, 100 + dy), cx());
  return () => stage.handlers.on_window_mouse_up[0](at(100 + dx, 100 + dy), cx());
}

for (const zoom of [1, 1.5]) test(`a dragged card lands under the pointer at app zoom ${zoom}`, () => {
  world({ zoom });
  const { c, tree } = make(), before = c.out.cards.find((k) => k.address === "a1"), z = c.view.z * zoom;
  drag(c, tree, "card-a1", 60, 30)();
  c.render(cx());
  const after = c.out.cards.find((k) => k.address === "a1");
  assert.ok(Math.abs(after.x - before.x - 60 / z) < 0.01 && Math.abs(after.y - before.y - 30 / z) < 0.01, JSON.stringify({ before, after }));
  assert.ok(H.shared["hq.canvas"].cards.a1);
});

test("dragging one project leaves the other where it was", () => {
  world();
  const { c, tree } = make(), other = { ...c.out.frames[1] };
  drag(c, tree, `frame-${c.out.frames[0].id}`, -80, -40)();
  c.render(cx());
  assert.equal(c.out.frames[1].x, other.x); assert.equal(c.out.frames[1].y, other.y);
});

test("Esc during a drag puts everything back and writes nothing", () => {
  world();
  const { c, tree } = make(), before = { ...c.out.cards[0] }, drop = drag(c, tree, "card-a1", 90, 90);
  byId(tree, "canvas").handlers.on_key_down[0]({ key: "escape" }, cx());
  drop(); c.render(cx());
  assert.deepEqual(c.out.cards[0], before); assert.equal(H.shared["hq.canvas"], undefined);
});

const press = (c, tree, id) => drag(c, tree, id, 1, 1)();

test("a click opens that card's own terminal, gives it the keyboard and moves nothing", () => {
  world(); later = [];
  const { c, tree } = make();
  press(c, tree, "card-a2");
  assert.equal(calls("openOverlay").length, 0, "waits for a second press");
  later.forEach((fn) => fn());
  const [, spec] = calls("openOverlay")[0];
  assert.equal(spec.layout.children[1].content.terminal, "a2"); assert.equal(spec.layout.children[0].content.props.address, "a2");
  assert.deepEqual(calls("run").at(-1), ["run", "pane.focus", { terminal: "a2" }]);
  assert.equal(H.shared["hq.canvas"], undefined);
});

test("a double click goes to the tab and opens no window", () => {
  world(); later = [];
  const { c, tree } = make();
  press(c, tree, "card-a2"); press(c, tree, "card-a2");
  later.forEach((fn) => fn());
  assert.equal(calls("openOverlay").length, 0);
  assert.deepEqual(calls("run").map((x) => x[1]), ["layout.select", "agent.focus"]);
  assert.deepEqual(calls("run")[1][2], { terminal: "a2" });
});

test("sample data opens no terminal", () => {
  world(); later = []; H.shared["hq.demo"] = true;
  const { c } = make();
  c.openCard({ frame: c.shown.frames[0], card: c.shown.frames[0].cards[0] });
  assert.equal(calls("openOverlay").length + calls("run").length, 0);
});

test("pinch keeps the point under the fingers", () => {
  world();
  const { c, tree } = make(), v = c.view, p = { x: 300, y: 200 }, world0 = [(p.x - v.x) / v.z, (p.y - v.y) / v.z];
  byId(tree, "canvas").handlers.on_pinch[0]({ delta: 0.2, position: p, local_position: p }, cx());
  const w = c.view;
  assert.ok(Math.abs((p.x - w.x) / w.z - world0[0]) < 0.01 && Math.abs((p.y - w.y) / w.z - world0[1]) < 0.01);
});

test("tidy asks first and only the second press clears the places", () => {
  world();
  const { c, tree } = make();
  drag(c, tree, "card-a1", 70, 70)();
  const saved = H.shared["hq.canvas"];
  c.tidyUp(cx()); assert.equal(H.shared["hq.canvas"], saved);
  c.tidyUp(cx()); assert.deepEqual(H.shared["hq.canvas"].cards, {});
});

test("terminal text is read, shown and never put in shared state", async () => {
  world(); H.hc = () => ({ code: 0, stdout: "TOKEN=sample\n" });
  const { c } = make();
  c.read(cx()); await settle(); c.keep(); c.render(cx());
  assert.deepEqual(c.text.get("a1").lines, ["TOKEN=sample"]);
  assert.ok(!JSON.stringify([H.shared, calls("setShared")]).includes("TOKEN=sample"));
});

test("nothing is read while hidden, on another screen, zoomed far out or in sample mode", () => {
  for (const hide of [() => screen("workview"), () => { H.window = { visible: false }; }, (c) => { c.view = { ...c.view, z: 0.2 }; }, () => { H.shared["hq.demo"] = true; }]) {
    world(); const { c } = make(); hide(c); c.read(cx());
    assert.equal(calls("hc").length, 0, String(hide));
  }
});

test("at most eight reads run at once, every card gets its turn, and a hung one is given up on", async () => {
  world(); H.hc = () => new Promise(() => {});
  H.spaces = Array.from({ length: 20 }, (_, i) => ({ id: `s${i}`, name: `p${i}`, folder: `/x/${i}`, tabs: [] }));
  H.agents = H.spaces.map((s, i) => ({ address: `a${i}`, space: s.id, space_name: s.name, app: "claude-code", status: "idle", tab_name: "Claude", tab: null }));
  H.terminals = H.agents.map((a) => ({ address: a.address, labels: {} }));
  const { c } = make(); c.view = { ...c.view, z: 0.43, x: 0, y: 0 }; c.size = { w: 9000, h: 9000 };
  const now = Date.now; let t = now();
  try {
    Date.now = () => t;
    c.read(cx()); c.read(cx());
    assert.equal(calls("hc").length, 8);
    t += 16000; c.read(cx()); t += 16000; c.read(cx());
    assert.equal(new Set(calls("hc").map((x) => x[1][1])).size, 20);
  } finally { Date.now = now; }
});

const place = (c) => { c.keep(); return H.shared["hq.canvas"]; };

test("a machine that comes online while another screen is up loses no places", () => {
  world();
  H.machines = [{ name: null, layout: "ready" }, { name: "vps", layout: "loading" }];
  H.shared["hq.canvas"] = { size: "m", frames: { "space:vps/s1": { x: 900, y: 0 } }, cards: { "vps/t1": { x: 20, y: 60, f: "space:vps/s1" } }, view: null };
  const { c } = make(); place(c);
  screen("workview"); H.machines = [{ name: null, layout: "ready" }, { name: "vps", layout: "ready" }];
  const kept = place(c);
  assert.ok(kept.cards["vps/t1"] && kept.frames["space:vps/s1"]);
  screen("canvas"); // seen again before it is drawn: judged by the last draw
  assert.ok(place(c).cards["vps/t1"]);
});

test("nothing is forgotten before the local layout has loaded; a closed terminal is, once it has", () => {
  world();
  H.machines = [{ name: null, layout: "loading" }];
  H.shared["hq.canvas"] = { size: "m", frames: {}, cards: { gone: { x: 1, y: 1 } }, view: null };
  const { c } = make(); assert.ok(place(c).cards.gone);
  H.machines = [{ name: null, layout: "ready" }]; c.render(cx());
  assert.equal(place(c).cards.gone, undefined);
});

test("leaving sample mode keeps the real places and the real view", () => {
  world();
  const real = { size: "m", frames: { "space:sk": { x: 50, y: 50 } }, cards: { a1: { x: 14, y: 48, f: "space:sk" } }, view: { x: 5, y: 6, z: 0.7 } };
  H.shared["hq.canvas"] = real; H.shared["hq.demo"] = true;
  const { c } = make(); c.keep(); c.look({ x: 1, y: 1, z: 1 }, cx());
  H.shared["hq.demo"] = false; c.movedAt = 1;
  assert.deepEqual(place(c), real, "not drawn yet");
  c.render(cx());
  assert.deepEqual(c.view, real.view);
  assert.deepEqual(place(c).cards.a1, real.cards.a1); assert.deepEqual(place(c).view, real.view);
});

test("projects that load late are fitted into view; once something was moved the view stays", () => {
  world(); const all = [H.spaces, H.agents]; H.spaces = []; H.agents = [];
  const { c } = make(); [H.spaces, H.agents] = all;
  const tree = c.render(cx()), b = c.out.frames, v = c.view, mid = (Math.min(...b.map((f) => f.x)) + Math.max(...b.map((f) => f.x + f.w))) / 2;
  assert.ok(Math.abs(mid * v.z + v.x - c.size.w / 2) < 1);
  drag(c, tree, "card-a1", 300, 0)(); c.render(cx());
  assert.deepEqual(c.view, v);
});

test("renaming a project keeps its place", () => {
  world();
  const { c, tree } = make(); drag(c, tree, "frame-space:sk", 80, 40)(); c.render(cx()); c.keep();
  const before = { ...c.out.frames.find((f) => f.id === "space:sk") };
  H.spaces[0].name = "yeni"; H.agents[0].space_name = "yeni";
  c.render(cx()); c.keep();
  assert.deepEqual(c.out.frames.find((f) => f.id === "space:sk"), before);
});

test("a wheel pans in the finger's direction, with the command key it zooms", () => {
  world({ zoom: 2 });
  const { c, tree } = make(), v = c.view, wheel = byId(tree, "canvas").handlers.on_scroll_wheel[0];
  wheel({ ...at(10, 10), delta: { x: 20, y: -40 }, modifiers: {} }, cx());
  assert.deepEqual(c.view, { ...v, x: v.x + 10, y: v.y - 20 });
  wheel({ ...at(10, 10), delta: { x: 0, y: 40 }, modifiers: { platform: true } }, cx());
  assert.ok(c.view.z > v.z);
});

test("the waiting button shows only while someone waits", () => {
  world(); assert.equal(byId(make().tree, "canvas-waiting"), undefined);
  world({ status: "blocked" }); assert.ok(byId(make().tree, "canvas-waiting"));
});

test("open here: the chosen agent or a plain shell starts in that project, unfocused", async () => {
  const { Hire } = await import("./hire.js");
  world(); H.props = { space: "sk", overlay: "o1" }; H.knownAgents = [{ key: "claude", name: "Claude", installed: true, run: ["claude"] }, { key: "x", name: "X", installed: false, run: ["x"] }];
  const h = new Hire(); h.init({}, cx()); await settle();
  const tree = h.render(cx());
  assert.equal(byId(tree, "hire-x"), undefined);
  byId(tree, "hire-claude").handlers.on_click[0]({}, cx()); await settle();
  byId(tree, "hire-terminal").handlers.on_click[0]({}, cx()); await settle();
  H.props = null;
  assert.deepEqual(calls("exec").map((x) => x[2]), [
    ["do", "tab.new", "--space", "sk", "--name", "Claude", "--argv", '["claude"]', "--focus", "false"],
    ["do", "tab.new", "--space", "sk", "--focus", "false"],
  ]);
  assert.equal(calls("closeOverlay").length, 2);
});

const step = (c) => { c.render(cx()); c.keep(); return H.shared["hq.canvas"]; };

test("a card that leaves its project for a moment comes back to its own place", () => {
  world(); H.machines = [{ name: null, layout: "ready" }];
  H.shared["hq.canvas"] = { size: "m", frames: {}, cards: { a1: { x: 700, y: 700, f: "space:sp" } }, view: null };
  H.terminals[0].labels = { "org.project": "pafa" };
  const { c } = make(); const here = { ...step(c).cards.a1 };
  H.terminals[0].labels = {}; assert.equal(step(c).cards.a1.f, "space:sk");
  H.terminals[0].labels = { "org.project": "pafa" };
  const back = step(c).cards.a1;
  assert.deepEqual([back.x, back.y, back.f], [here.x, here.y, "space:sp"]);
});

test("a project that grows covers no other; one the person placed stays", () => {
  world(); const { c, tree } = make(); step(c);
  drag(c, tree, "frame-space:sp", 5, 0)(); step(c);
  const placed = { ...c.out.frames.find((f) => f.id === "space:sp") };
  for (const i of [3, 4]) { H.agents.push({ ...H.agents[0], address: `a${i}` }); H.terminals.push({ address: `a${i}`, labels: {} }); step(c); }
  const [a, b] = c.out.frames;
  assert.ok(a.x + a.w <= b.x || b.x + b.w <= a.x || a.y + a.h <= b.y || b.y + b.h <= a.y, JSON.stringify([a, b]));
  assert.deepEqual(c.out.frames.find((f) => f.id === "space:sp"), placed);
  assert.deepEqual({ x: a.ox, y: a.oy }, { x: H.shared["hq.canvas"].frames["space:sk"].x, y: H.shared["hq.canvas"].frames["space:sk"].y }, "the new place is kept");
});

test("a plain terminal stays in its own project when the agent beside it is labelled elsewhere", () => {
  world(); H.spaces[0].tabs = [{ id: "tk", name: "sh" }]; H.panes = [{ terminal: "t9", tab: "tk", name: null, program: { name: "zsh" }, status: null }];
  H.terminals[0].labels = { "org.project": "pafa" };
  const { c } = make(); H.panes = [];
  assert.deepEqual(["a1", "t9"].map((a) => c.out.cards.find((k) => k.address === a).frame), ["space:sp", "space:sk"]);
});

test("a drag begun in sample mode never writes over the real places", () => {
  world(); const real = { size: "m", frames: { "space:sk": { x: 50, y: 50 } }, cards: { a1: { x: 14, y: 48, f: "space:sk" } }, view: null };
  H.shared["hq.canvas"] = real; H.shared["hq.demo"] = true;
  const { c, tree } = make(), drop = drag(c, tree, `frame-${c.out.frames[0].id}`, 60, 60);
  H.shared["hq.demo"] = false; drop();
  assert.equal(H.shared["hq.canvas"], real);
});

test("an empty department's frame keeps its place", () => {
  world(); H.machines = [{ name: null, layout: "ready" }]; H.terminals[0].labels = { "org.dept": "development" };
  H.shared["hq.canvas"] = { size: "m", frames: { "dept:development": { x: 900, y: 900 } }, cards: {}, view: null };
  const { c } = make(); step(c);
  const a = H.agents.shift(); step(c); H.agents.unshift(a);
  assert.deepEqual(step(c).frames["dept:development"], { x: 900, y: 900 });
});

test("a drag started right after a click opens no window", () => {
  world(); later = [];
  const { c, tree } = make(); press(c, tree, "card-a1");
  byId(tree, "card-a1").handlers.on_mouse_down[0](at(1, 1), cx());
  later.forEach((fn) => fn());
  assert.equal(calls("openOverlay").length, 0);
});

test("the view a person settled on is saved and comes back", () => {
  world(); const { c } = make(); c.look({ x: 5, y: 6, z: 0.7 }, cx()); c.movedAt = 1; c.keep();
  assert.deepEqual(H.shared["hq.canvas"].view, { x: 5, y: 6, z: 0.7 });
  assert.deepEqual(make().c.view, { x: 5, y: 6, z: 0.7 });
});

test("a card's corner sizes it, its neighbours keep their distance, and the size stays with the card", () => {
  world();
  const { c, tree } = make(), a = c.out.cards.find((k) => k.address === "a1"), z = c.view.z;
  const mates = c.out.cards.filter((k) => k.frame === a.frame && k !== a);
  drag(c, tree, "card-size-a1", 100 * z, 50 * z)(); c.render(cx()); c.keep(); c.render(cx());
  const b = c.out.cards.find((k) => k.address === "a1");
  assert.ok(Math.abs(b.w - a.w - 100) < 0.01 && Math.abs(b.h - a.h - 50) < 0.01); assert.equal(b.x, a.x);
  for (const m of mates) { const n = c.out.cards.find((k) => k.address === m.address); assert.ok(n.x >= b.x + b.w || n.x + n.w <= b.x || n.y >= b.y + b.h || n.y + n.h <= b.y, m.address); }
  assert.equal(calls("run").length, 0, "no click");
  c.nextSize(cx()); c.render(cx()); assert.equal(c.out.cards.find((k) => k.address === "a1").w, b.w);
});

test("the size button goes round, keeps the zoom and ends where it began", () => {
  world();
  const { c } = make(), first = JSON.stringify(c.out.cards.map((k) => [Math.round(k.x), Math.round(k.y), k.w])), z = c.view.z, seen = [];
  for (let i = 0; i < 3; i += 1) { byId(c.render(cx()), "canvas-size").handlers.on_click[0]({}, cx()); c.render(cx()); seen.push(H.shared["hq.canvas"].size); assert.equal(c.view.z, z); }
  assert.deepEqual(seen, ["l", "s", "m"]); assert.equal(JSON.stringify(c.out.cards.map((k) => [Math.round(k.x), Math.round(k.y), k.w])), first);
});

test("places from before sizes are spread once, and the view shows all again", () => {
  world(); H.shared["hq.canvas"] = { frames: { "space:sk": { x: 310, y: 184, m: true } }, cards: {}, view: { x: 1, y: 1, z: 1 } };
  make(); const once = H.shared["hq.canvas"]; assert.equal(once.size, "m"); assert.equal(once.view, null);
  assert.ok(Math.abs(once.frames["space:sk"].x - 380) < 0.01 && once.frames["space:sk"].m); make(); assert.equal(H.shared["hq.canvas"], once);
});
