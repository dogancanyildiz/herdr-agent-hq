// Drives the real sidebar (Tree) through its own handlers with Herdr and gpui replaced by recording doubles
// (test-stubs/): department header reordering and "choose existing folder…".
import { test } from "node:test";
import assert from "node:assert/strict";
import { registerHooks } from "node:module";

const stubs = { herdr: "herdr.mjs", "gpui-kit": "gpui.mjs", "gpui-base": "gpui.mjs" };
registerHooks({ resolve: (spec, ctx, next) => stubs[spec] ? { url: new URL(`./test-stubs/${stubs[spec]}`, import.meta.url).href, shortCircuit: true } : next(spec, ctx) });
const H = (globalThis.__herdr = { shared: {}, spaces: [], agents: [], terminals: [], settings: { zoom: 1 }, calls: [] });
const { default: Tree } = await import("./tree.js");
const { walk } = await import("./test-stubs/gpui.mjs");
const { reorderDecision, spaceForFolder } = await import("./treehelpers.js");

const space = (id, name, folder = `/x/${name}`, extra = {}) => ({ id, name, folder, tabs: [], ...extra });
const agent = (address, sp, name) => ({ address, space: sp, space_name: name, app: "claude-code", status: "idle", tab_name: "Claude Code", tab: null });
function world(extra = {}) {
  H.spaces = [space("sdev", "Development", "/x/Development"), space("sops", "Ops"), space("sdes", "Design"), space("sk", "kenet", "/x/Development/kenet")];
  H.agents = [agent("a1", "sdev", "Development"), agent("a2", "sops", "Ops"), agent("a3", "sdes", "Design"), agent("a4", "sk", "kenet")];
  H.terminals = H.agents.map((a) => ({ address: a.address, labels: {} }));
  H.shared = { "hq.org": { departments: [{ id: "design", name: "Design" }], assign: { sdes: "design" } } };
  H.calls = []; H.picked = null; H.exec = null;
  Object.assign(H, extra);
}
const cx = () => ({ notify() {}, stop_propagation() {}, focus_handle: () => ({ focus() {} }), timer: { every() {}, after() {} }, spawn(fn) { return fn(this); }, sleep: async () => {} });
const byId = (tree, id) => [...walk(tree)].find((n) => n.props.id === id);
const owner = (tree, handler) => [...walk(tree)].find((n) => n.handlers[handler]);
const writes = () => H.calls.filter((c) => c[0] === "setShared" && c[1] === "hq.org");

/** Press on header `from`, move 10 px, then over `to` in its upper (`after` false) or lower half; release. */
function dragHeader(from, to, { after = false, leave = false, esc = false, dist = 10 } = {}) {
  const t = new Tree(); t.init({}, cx());
  let tree = t.render(cx());
  byId(tree, `tree-dept-${from}`).handlers.on_mouse_down[0]({ button: "left", position: { x: 50, y: 100 } }, cx());
  owner(tree, "on_window_mouse_move").handlers.on_window_mouse_move[0]({ position: { x: 50, y: 100 + dist }, pressed_button: "left" }, cx());
  tree = t.render(cx());
  if (to) {
    const head = byId(tree, `tree-dept-${to}`);
    head.handlers.on_hover?.forEach((h) => h(true, cx()));
    head.handlers.on_mouse_move?.forEach((h) => h({ position: { x: 50, y: 0 }, local_position: { x: 10, y: after ? 20 : 4 }, bounds: { x: 0, y: 0, width: 200, height: 24 }, pressed_button: "left" }, cx()));
    if (leave) head.handlers.on_hover.forEach((h) => h(false, cx()));
  }
  tree = t.render(cx());
  if (esc) owner(tree, "on_key_down").handlers.on_key_down[0]({ key: "escape" }, cx());
  owner(tree, "on_window_mouse_up").handlers.on_window_mouse_up[0]({ button: "left", position: { x: 50, y: 0 } }, cx());
  return { t, tree };
}
const order = () => H.shared["hq.org"].order;

test("header drag: drop on the upper half lands before, on the lower half after, in both directions", () => {
  world(); dragHeader("design", "development");
  assert.deepEqual(order(), ["design", "development", "ops"]);
  world(); dragHeader("design", "development", { after: true });
  assert.deepEqual(order(), ["development", "design", "ops"]);
  world(); dragHeader("development", "design", { after: true });
  assert.deepEqual(order(), ["ops", "design", "development"]);
  world(); dragHeader("development", "design");
  assert.deepEqual(order(), ["ops", "development", "design"]);
  assert.deepEqual(H.shared["hq.org"].assign, { sdes: "design" }, "only the order changes");
});

test("header drag: the highlight edge shows the landing side", () => {
  world();
  const t = new Tree(); t.init({}, cx());
  let tree = t.render(cx());
  byId(tree, "tree-dept-design").handlers.on_mouse_down[0]({ button: "left", position: { x: 50, y: 100 } }, cx());
  owner(tree, "on_window_mouse_move").handlers.on_window_mouse_move[0]({ position: { x: 50, y: 120 }, pressed_button: "left" }, cx());
  for (const [y, edge] of [[4, "border_t"], [20, "border_b"]]) {
    byId(t.render(cx()), "tree-dept-ops").handlers.on_mouse_move[0]({ position: { x: 0, y: 0 }, local_position: { x: 0, y }, bounds: { width: 200, height: 24 } }, cx());
    const head = byId(t.render(cx()), "tree-dept-ops");
    assert.ok(edge in head.props && !((edge === "border_t" ? "border_b" : "border_t") in head.props), edge);
  }
});

test("header drag writes nothing: a click, released off every header, Esc, onto itself, demo", () => {
  for (const [why, opts, from, to] of [["click", { dist: 3 }, "design", "development"], ["off every header", { leave: true }, "design", "development"],
    ["Esc", { esc: true }, "design", "development"], ["onto itself", {}, "design", "design"]]) {
    world(); dragHeader(from, to, opts);
    assert.equal(writes().length, 0, why);
  }
  world(); H.shared["hq.demo"] = true;
  const t = new Tree(); t.init({}, cx());
  const head = [...walk(t.render(cx()))].find((n) => String(n.props.id).startsWith("tree-dept-"));
  head.handlers.on_mouse_down[0]({ button: "left", position: { x: 50, y: 100 } }, cx());
  assert.equal(t.dragDept, null, "demo: no drag starts");
  t.dragDept = { from: "design", to: "development", moved: true };
  owner(t.render(cx()), "on_window_mouse_up").handlers.on_window_mouse_up[0]({ button: "left" }, cx());
  assert.equal(writes().length, 0, "demo: a drag in flight never writes");
});

test("reorderDecision", () => {
  const d = { from: "a", to: "b", moved: true, after: true };
  assert.deepEqual(reorderDecision(d, false), { from: "a", to: "b", after: true });
  assert.equal(reorderDecision(d, true), null);
  assert.equal(reorderDecision({ ...d, moved: false }, false), null);
  assert.equal(reorderDecision({ ...d, to: null }, false), null);
  assert.equal(reorderDecision({ ...d, to: "a" }, false), null);
  assert.equal(reorderDecision(null, false), null);
});

test("spaceForFolder: trailing slashes, symlinks resolved, local only", () => {
  const spaces = [space("s1", "web", "/x/web/"), space("s2", "remote", "/x/api", { machine: "pi" }), space("s3", "real", "/x/Development/real")];
  assert.equal(spaceForFolder(spaces, "/x/web")?.id, "s1");
  assert.equal(spaceForFolder(spaces, "/x/web//")?.id, "s1");
  assert.equal(spaceForFolder(spaces, "/x/api"), null, "a space on another machine is not this folder");
  assert.equal(spaceForFolder(spaces, "/x/dev/real"), null);
  assert.equal(spaceForFolder(spaces, "/x/dev/real", "/x/Development/real")?.id, "s3", "a symlink to a known folder");
  assert.equal(spaceForFolder([space("r", "root", "/")], "/")?.id, "r");
});

async function pick(folder, realpath = null) {
  H.picked = folder;
  H.exec = (cmd) => (cmd === "realpath" ? (realpath ? { code: 0, stdout: `${realpath}\n` } : { code: 1, stdout: "" }) : { code: 0, stdout: "" });
  const t = new Tree(); t.init({}, cx());
  t.render(cx());
  await t.pickExisting("design", cx());
}

test("choose existing folder: a known space moves; a department room only gets selected", async () => {
  world(); await pick("/x/Development/kenet/");
  assert.equal(H.shared["hq.org"].assign.sk, "design");
  world(); await pick("/x/link", "/x/Development/kenet");
  assert.equal(H.shared["hq.org"].assign.sk, "design", "through a symlink");
  world(); await pick("/x/Development");
  assert.equal(writes().length, 0, "the Development room is never filed as a project");
  assert.ok(H.calls.some((c) => c[0] === "notify" && c[1].level === "info"));
  assert.ok(H.calls.some((c) => c[0] === "run" && c[1] === "space.select" && c[2].id === "sdev"));
});

test("choose existing folder: a new space that never shows up is reported; demo does nothing", async () => {
  world(); await pick("/x/new");
  assert.ok(H.calls.some((c) => c[0] === "run" && c[1] === "space.new"));
  assert.ok(H.calls.some((c) => c[0] === "notify" && c[1].level === "error"), "openSpace found no space: error toast");
  world(); H.shared["hq.demo"] = true; await pick("/x/Development/kenet");
  assert.ok(!H.calls.some((c) => c[0] === "pickFolder" || (c[0] === "setShared" && c[1] === "hq.org")));
});
