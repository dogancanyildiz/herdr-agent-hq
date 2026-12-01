// Drives the real Floor view through its own handlers (press on a project cluster, window moves, window
// release), with Herdr and gpui replaced by recording doubles (test-stubs/), and checks what gets written.
import { test } from "node:test";
import assert from "node:assert/strict";
import { registerHooks } from "node:module";

const stubs = { herdr: "herdr.mjs", "gpui-kit": "gpui.mjs", "gpui-base": "gpui.mjs" };
registerHooks({ resolve: (spec, ctx, next) => stubs[spec] ? { url: new URL(`./test-stubs/${stubs[spec]}`, import.meta.url).href, shortCircuit: true } : next(spec, ctx) });
const H = (globalThis.__herdr = { shared: {}, spaces: [], agents: [], terminals: [], settings: { zoom: 1 }, calls: [] });
const { default: Floor } = await import("./floor.js");
const { walk } = await import("./test-stubs/gpui.mjs");

const space = (id, name) => ({ id, name, folder: `/x/${name}`, tabs: [] });
const agent = (address, sp, name) => ({ address, space: sp, space_name: name, app: "claude-code", status: "idle", tab_name: "Claude Code", tab: null });
function world({ zoom = 1, store = { departments: [], assign: {} } } = {}) {
  H.spaces = [space("sdev", "Development"), space("sops", "Ops"), space("sk", "kenet"), space("sp", "pafa-web")];
  H.agents = [agent("a1", "sdev", "Development"), agent("a2", "sops", "Ops"), agent("a3", "sk", "kenet"), agent("a4", "sp", "pafa-web")];
  H.terminals = H.agents.map((a) => ({ address: a.address, labels: {} }));
  H.shared = { "hq.org": store }; H.settings = { zoom }; H.calls = [];
}
const cx = () => ({ notify() {}, stop_propagation() {}, focus_handle: () => ({ focus() {} }), timer: { every() {}, after() {} }, spawn() {} });
const byId = (tree, id) => [...walk(tree)].find((n) => n.props.id === id);
const owner = (tree, handler) => [...walk(tree)].find((n) => n.handlers[handler]);

/**
 * Press on `projectId`, move to `drop` (default: the middle of `targetId`), release. The floor area sits at
 * `origin` in the window and `zoom` scales window pixels like Herdr does. `windowLocal` is what window
 * listeners get as local_position; Herdr does not promise it is measured from the floor area, so by
 * default it is measured from somewhere else (the page), 140 px off.
 */
function drag(projectId, targetId, { origin = { x: 300, y: 250 }, zoom = 1, drop: at = null, windowLocal = (p) => ({ x: p.x, y: p.y + 140 }) } = {}) {
  const f = new Floor(); f.init({}, cx());
  let tree = f.render(cx());
  const zone = byId(tree, `floor-zone-${projectId}`);
  const from = f.layout.zones.find((r) => r.id === projectId), to = f.layout.zones.find((r) => r.id === targetId);
  const win = (p) => ({ x: (origin.x + p.x) * zoom, y: (origin.y + p.y) * zoom });
  const grab = { x: from.x + 20, y: from.y + 10 }, drop = at ?? { x: to.x + to.width / 2, y: to.y + to.height / 2 };
  zone.handlers.on_mouse_down[0]({ button: "left", position: win(grab), local_position: { x: 20 * zoom, y: 10 * zoom } }, cx());
  for (const t of [0.1, 0.5, 1]) {
    const p = { x: grab.x + (drop.x - grab.x) * t, y: grab.y + (drop.y - grab.y) * t };
    const local = windowLocal(p);
    owner(tree, "on_window_mouse_move").handlers.on_window_mouse_move[0]({ position: win(p), local_position: { x: local.x * zoom, y: local.y * zoom }, pressed_button: "left" }, cx());
    tree = f.render(cx());
  }
  const held = f.drag;
  owner(tree, "on_window_mouse_up").handlers.on_window_mouse_up[0]({ button: "left", position: win(drop) }, cx());
  return { f, held, tree: f.render(cx()) };
}

test("dropping a project on another department moves it there", () => {
  world();
  drag("project:kenet", "dept:ops");
  assert.equal(H.shared["hq.org"].assign?.sk, "ops");
});

test("reproduction: window listeners measure from another box; the drop still lands where the pointer is", () => {
  // Before the fix the floor trusted the window listener's local_position: with the page 140 px off the
  // floor area, the pointer over Ops hit the gap below it (stays) or a neighbour (wrong department).
  for (const windowLocal of [(p) => ({ x: p.x, y: p.y + 140 }), (p) => ({ x: p.x + 230, y: p.y }), () => ({ x: -1, y: -1 })]) {
    world();
    const { held, f } = drag("project:kenet", "dept:ops", { windowLocal });
    assert.equal(held.target, "dept:ops");
    const r = f.layout.zones.find((z) => z.id === "project:kenet");
    assert.ok(Math.abs(held.px - held.ox - (r.x + (f.layout.zones.find((z) => z.id === "dept:ops").x + f.layout.zones.find((z) => z.id === "dept:ops").width / 2 - r.x - 20))) < 1e-6, "the held cluster stays under the pointer");
    assert.equal(H.shared["hq.org"].assign?.sk, "ops");
  }
});

test("zoom and a scrolled page do not move the drop target", () => {
  for (const [zoom, origin] of [[2, { x: 300, y: 250 }], [1.25, { x: 240, y: -600 }]]) {
    world({ zoom });
    const { held } = drag("project:pafa-web", "dept:ops", { zoom, origin });
    assert.equal(H.shared["hq.org"].assign?.sp, "ops", `zoom ${zoom}: ${JSON.stringify(held)}`);
  }
});

test("labelled agents are cleared through hq.relabel so the drop takes effect", () => {
  world();
  H.terminals = H.terminals.map((t) => t.address === "a3" ? { ...t, labels: { "org.dept": "development" } } : t);
  drag("project:kenet", "dept:ops");
  assert.equal(H.shared["hq.org"].assign?.sk, "ops");
  assert.deepEqual(H.shared["hq.relabel"]?.terminals, ["a3"]);
  world();
  drag("project:kenet", "dept:ops");
  assert.equal(H.shared["hq.relabel"], undefined, "no request when nothing is labelled");
});

test("no write: dropping on empty floor, on its own department, or in demo mode", () => {
  world();
  drag("project:kenet", null, { drop: { x: 2, y: 2 } });
  assert.deepEqual(H.shared["hq.org"].assign, {});
  world();
  drag("project:kenet", "dept:development");
  assert.ok(!H.calls.some((c) => c[0] === "setShared" && c[1] === "hq.org"));
  world(); H.shared["hq.demo"] = true;
  const f = new Floor(); f.init({}, cx());
  const zone = [...walk(f.render(cx()))].find((n) => String(n.props.id).startsWith("floor-zone-project:"));
  assert.ok(zone, "demo floor has a project");
  assert.equal(zone.handlers.on_mouse_down, undefined, "demo: clusters take no press");
  f.startDrag({ position: { x: 1, y: 1 }, local_position: { x: 1, y: 1 } }, { id: "x", x: 0, y: 0 }, cx());
  assert.equal(f.drag, null, "demo: a drag never starts");
});

test("Esc and a release outside the window cancel", () => {
  world();
  const f = new Floor(); f.init({}, cx());
  let tree = f.render(cx());
  const r = f.layout.zones.find((z) => z.id === "project:kenet");
  byId(tree, "floor-zone-project:kenet").handlers.on_mouse_down[0]({ button: "left", position: { x: 300 + r.x, y: 250 + r.y }, local_position: { x: 0, y: 0 } }, cx());
  owner(tree, "on_window_mouse_move").handlers.on_window_mouse_move[0]({ position: { x: 400 + r.x, y: 300 + r.y }, pressed_button: "left" }, cx());
  byId(f.render(cx()), "floor-area").handlers.on_key_down[0]({ key: "escape" }, cx());
  assert.equal(f.drag, null);
  f.startDrag({ position: { x: 300 + r.x, y: 250 + r.y }, local_position: { x: 0, y: 0 } }, r, cx());
  owner(tree, "on_window_mouse_move").handlers.on_window_mouse_move[0]({ position: { x: 400, y: 300 } }, cx());
  assert.equal(f.drag, null, "a move without the left button ends the drag");
  assert.ok(!H.calls.some((c) => c[0] === "setShared" && c[1] === "hq.org"));
});
