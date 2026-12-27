// Drives the real Canvas view through its own handlers, with Herdr and gpui replaced by test-stubs/.
import { test } from "node:test";
import assert from "node:assert/strict";
import { registerHooks } from "node:module";

const stubs = { herdr: "herdr.mjs", "gpui-kit": "gpui.mjs", "gpui-base": "gpui.mjs" };
registerHooks({ resolve: (spec, ctx, next) => stubs[spec] ? { url: new URL(`./test-stubs/${stubs[spec]}`, import.meta.url).href, shortCircuit: true } : next(spec, ctx) });
const H = (globalThis.__herdr = { shared: {}, spaces: [], agents: [], terminals: [], settings: { zoom: 1 }, calls: [] });
const { default: Canvas } = await import("./canvas.js");
const { walk } = await import("./test-stubs/gpui.mjs");

function world({ zoom = 1, status = "idle" } = {}) {
  H.spaces = [{ id: "sk", name: "kenet", folder: "/x/kenet", tabs: [] }, { id: "sp", name: "pafa", folder: "/x/pafa", tabs: [] }];
  H.agents = H.spaces.map((s, i) => ({ address: `a${i + 1}`, space: s.id, space_name: s.name, app: "claude-code", status, tab_name: "Claude", tab: null }));
  H.terminals = H.agents.map((a) => ({ address: a.address, labels: {} }));
  H.shared = {}; H.settings = { zoom }; H.calls = [];
}
const cx = () => ({ notify() {}, stop_propagation() {}, focus_handle: () => ({ focus() {} }), timer: { every() {}, after() {} }, spawn() {} });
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

test("a press without movement opens the terminal and moves nothing", () => {
  world();
  const { c, tree } = make(); let opened = null;
  c.openCard = ({ card }) => { opened = card.address; };
  drag(c, tree, "card-a2", 1, 1)();
  assert.equal(opened, "a2"); assert.equal(H.shared["hq.canvas"], undefined);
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

test("terminal text never reaches shared state", () => {
  world();
  const { c } = make();
  c.text.set("a1", { lines: ["TOKEN=sample"] }); c.keep();
  assert.ok(!JSON.stringify(H.shared).includes("TOKEN=sample"));
});

test("the waiting button shows only while someone waits", () => {
  world(); assert.equal(byId(make().tree, "canvas-waiting"), undefined);
  world({ status: "blocked" }); assert.ok(byId(make().tree, "canvas-waiting"));
});
