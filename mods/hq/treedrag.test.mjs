// Drives the real sidebar (Tree) through its own handlers with Herdr and gpui replaced by recording doubles
// (test-stubs/): department header reordering, project row reordering/moving and "choose existing folder…".
import { test } from "node:test";
import assert from "node:assert/strict";
import { registerHooks } from "node:module";

const stubs = { herdr: "herdr.mjs", "gpui-kit": "gpui.mjs", "gpui-base": "gpui.mjs" };
registerHooks({ resolve: (spec, ctx, next) => stubs[spec] ? { url: new URL(`./test-stubs/${stubs[spec]}`, import.meta.url).href, shortCircuit: true } : next(spec, ctx) });
const H = (globalThis.__herdr = { shared: {}, spaces: [], agents: [], terminals: [], settings: { zoom: 1 }, calls: [] });
const { default: Tree } = await import("./tree.js");
const { walk } = await import("./test-stubs/gpui.mjs");
const { reorderDecision, projectDropDecision, spaceForFolder } = await import("./treehelpers.js");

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

// Three projects under Development (kenet, web, api) for the row drags.
function projects() {
  world();
  H.spaces.push(space("sw", "web", "/x/Development/web"), space("sa", "api", "/x/Development/api"));
  H.agents.push(agent("a5", "sw", "web"), agent("a6", "sa", "api"));
  H.terminals = H.agents.map((a) => ({ address: a.address, labels: {} }));
}
const devRows = (tree) => [...walk(tree)].map((n) => String(n.props.id ?? "")).filter((id) => /^tree-project:/.test(id));

/** Press on row `from`, move `dist` px, then over row (or header) `to` in its upper/lower half; release. */
function dragRow(from, to, { after = false, leave = false, esc = false, dist = 10 } = {}) {
  const t = new Tree(); t.init({}, cx());
  let tree = t.render(cx());
  byId(tree, `tree-${from}`).handlers.on_mouse_down[0]({ button: "left", position: { x: 50, y: 100 } }, cx()); // [0] is the left press, [1] the right click
  owner(tree, "on_window_mouse_move").handlers.on_window_mouse_move[0]({ position: { x: 50, y: 100 + dist }, pressed_button: "left" }, cx());
  tree = t.render(cx());
  if (to) {
    const el = byId(tree, `tree-${to}`);
    el.handlers.on_hover?.forEach((h) => h(true, cx()));
    el.handlers.on_mouse_move?.forEach((h) => h({ position: { x: 50, y: 0 }, local_position: { x: 10, y: after ? 20 : 4 }, bounds: { x: 0, y: 0, width: 200, height: 28 }, pressed_button: "left" }, cx()));
    if (leave) el.handlers.on_hover.forEach((h) => h(false, cx()));
  }
  tree = t.render(cx());
  if (esc) owner(tree, "on_key_down").handlers.on_key_down[0]({ key: "escape" }, cx());
  owner(tree, "on_window_mouse_up").handlers.on_window_mouse_up[0]({ button: "left", position: { x: 50, y: 0 } }, cx());
  return { t, tree: t.render(cx()) };
}

test("project row drag: reorders inside its department before/after, and the sidebar shows the new order", () => {
  projects();
  const fresh = new Tree(); fresh.init({}, cx());
  assert.deepEqual(devRows(fresh.render(cx())), ["tree-project:kenet", "tree-project:web", "tree-project:api"]);
  const { tree } = dragRow("project:api", "project:kenet");
  assert.deepEqual(H.shared["hq.org"].projectOrder.development, ["sa", "sk", "sw"]);
  assert.deepEqual(devRows(tree), ["tree-project:api", "tree-project:kenet", "tree-project:web"]);
  assert.deepEqual(H.shared["hq.org"].assign, { sdes: "design" }, "assign untouched");
  projects(); dragRow("project:kenet", "project:web", { after: true });
  assert.deepEqual(H.shared["hq.org"].projectOrder.development, ["sw", "sk", "sa"]);
});

test("project row drag: the highlight edge shows the landing side", () => {
  projects();
  const t = new Tree(); t.init({}, cx());
  let tree = t.render(cx());
  byId(tree, "tree-project:kenet").handlers.on_mouse_down[0]({ button: "left", position: { x: 50, y: 100 } }, cx());
  owner(tree, "on_window_mouse_move").handlers.on_window_mouse_move[0]({ position: { x: 50, y: 120 }, pressed_button: "left" }, cx());
  for (const [y, edge] of [[4, "border_t"], [20, "border_b"]]) {
    byId(t.render(cx()), "tree-project:api").handlers.on_mouse_move[0]({ position: { x: 0, y: 0 }, local_position: { x: 0, y }, bounds: { width: 200, height: 28 } }, cx());
    const row = byId(t.render(cx()), "tree-project:api");
    assert.ok(edge in row.props && !((edge === "border_t" ? "border_b" : "border_t") in row.props), edge);
  }
});

test("project row drag: over another department's header or rows it moves there", () => {
  projects(); dragRow("project:kenet", "dept-ops");
  assert.equal(H.shared["hq.org"].assign.sk, "ops");
  projects(); dragRow("project:kenet", "dept:design", { after: true });
  assert.equal(H.shared["hq.org"].assign.sk, "design", "onto another department's room row");
});

test("project row drag writes nothing: a click (and it still selects), off every row, Esc, onto itself, its own room, demo", () => {
  projects(); dragRow("project:kenet", "project:api", { dist: 3 });
  assert.equal(writes().length, 0, "click");
  for (const [why, opts, to] of [["off every row", { leave: true }, "project:api"], ["Esc", { esc: true }, "project:api"],
    ["onto itself", {}, "project:kenet"], ["its own room", {}, "dept:development"], ["its own header", {}, "dept-development"]]) {
    projects(); dragRow("project:kenet", to, opts);
    assert.equal(writes().length, 0, why);
  }
  projects();
  const t = new Tree(); t.init({}, cx());
  byId(t.render(cx()), "tree-project:kenet").handlers.on_click[0]({}, cx());
  assert.ok(H.calls.some((c) => c[0] === "run" && c[1] === "space.select" && c[2].id === "sk"), "a click selects the space");
  projects(); H.shared["hq.demo"] = true;
  const d = new Tree(); d.init({}, cx());
  const row = [...walk(d.render(cx()))].find((n) => String(n.props.id).startsWith("tree-project:"));
  assert.equal(row.handlers.on_mouse_down.length, 1, "demo: only the right click, no drag press");
  d.dragProj = { space: "sk", dept: "development", moved: true, to: { dept: "ops" } };
  owner(d.render(cx()), "on_window_mouse_up").handlers.on_window_mouse_up[0]({ button: "left" }, cx());
  assert.equal(writes().length, 0, "demo: a drag in flight never writes");
});

test("projectDropDecision", () => {
  const d = { space: "a", dept: "dev", moved: true, to: { dept: "dev", space: "b", after: true } };
  assert.deepEqual(projectDropDecision(d, false), { kind: "reorder", dept: "dev", from: "a", to: "b", place: "after" });
  assert.deepEqual(projectDropDecision({ ...d, to: { dept: "dev", space: "b" } }, false), { kind: "reorder", dept: "dev", from: "a", to: "b", place: "before" });
  assert.deepEqual(projectDropDecision({ ...d, to: { dept: "ops", space: "b", after: false } }, false), { kind: "move", space: "a", dept: "ops", to: "b", place: "before" });
  assert.deepEqual(projectDropDecision({ ...d, to: { dept: "ops", space: "b", after: true } }, false), { kind: "move", space: "a", dept: "ops", to: "b", place: "after" });
  assert.deepEqual(projectDropDecision({ ...d, to: { dept: "ops" } }, false), { kind: "move", space: "a", dept: "ops" }, "a header has no row: append");
  assert.equal(projectDropDecision(d, true), null);
  assert.equal(projectDropDecision({ ...d, to: { dept: "ops", space: "b", after: true } }, true), null, "demo");
  assert.equal(projectDropDecision({ ...d, moved: false }, false), null);
  assert.equal(projectDropDecision({ ...d, to: null }, false), null);
  assert.equal(projectDropDecision({ ...d, to: { dept: "dev" } }, false), null);
  assert.equal(projectDropDecision({ ...d, to: { dept: "dev", space: "a" } }, false), null);
});

test("project row drag: onto another department's row lands before or after it; a header still appends", () => {
  const ops = () => {
    projects();
    H.spaces.push(space("so1", "alpha"), space("so2", "beta"));
    H.agents.push(agent("a7", "so1", "alpha"), agent("a8", "so2", "beta"));
    H.terminals = H.agents.map((a) => ({ address: a.address, labels: {} }));
    H.shared["hq.org"] = {
      departments: [{ id: "design", name: "Design" }],
      assign: { sdes: "design", so1: "ops", so2: "ops" },
      order: ["ops", "development", "design"],
      projectOrder: { development: ["sk", "sw", "sa"], ops: ["so1", "so2"], design: ["keep"] },
    };
  };
  const rows = (tree) => [...walk(tree)].map((n) => String(n.props.id ?? "")).filter((id) => /^tree-project:/.test(id));
  ops();
  const t = new Tree(); t.init({}, cx());
  let tree = t.render(cx());
  byId(tree, "tree-project:kenet").handlers.on_mouse_down[0]({ button: "left", position: { x: 50, y: 100 } }, cx());
  owner(tree, "on_window_mouse_move").handlers.on_window_mouse_move[0]({ position: { x: 50, y: 120 }, pressed_button: "left" }, cx());
  byId(t.render(cx()), "tree-project:alpha").handlers.on_mouse_move[0]({ position: { x: 0, y: 0 }, local_position: { x: 0, y: 4 }, bounds: { width: 200, height: 28 } }, cx());
  const edge = byId(t.render(cx()), "tree-project:alpha");
  assert.ok("border_t" in edge.props && !("border_b" in edge.props), "the edge shows above the other department's row");
  ops();
  const before = dragRow("project:kenet", "project:alpha");
  assert.equal(H.shared["hq.org"].assign.sk, "ops");
  assert.deepEqual(H.shared["hq.org"].projectOrder.ops, ["sk", "so1", "so2"]);
  assert.deepEqual(H.shared["hq.org"].projectOrder.development, ["sw", "sa"], "left the old list");
  assert.deepEqual(H.shared["hq.org"].projectOrder.design, ["keep"], "other lists stay");
  assert.deepEqual(H.shared["hq.org"].order, ["ops", "development", "design"]);
  assert.deepEqual(H.shared["hq.org"].departments, [{ id: "design", name: "Design" }]);
  assert.deepEqual(rows(before.tree).slice(0, 3), ["tree-project:kenet", "tree-project:alpha", "tree-project:beta"]);
  ops();
  const after = dragRow("project:kenet", "project:alpha", { after: true });
  assert.deepEqual(H.shared["hq.org"].projectOrder.ops, ["so1", "sk", "so2"]);
  assert.deepEqual(rows(after.tree).slice(0, 3), ["tree-project:alpha", "tree-project:kenet", "tree-project:beta"]);
  ops();
  dragRow("project:kenet", "dept-ops");
  assert.equal(H.shared["hq.org"].assign.sk, "ops");
  assert.deepEqual(H.shared["hq.org"].projectOrder.ops, ["so1", "so2", "sk"], "a header appends");
  assert.deepEqual(H.shared["hq.org"].projectOrder.design, ["keep"]);
});

const { remoteMachines, nextMachine, remoteProject } = await import("./treehelpers.js");

test("another machine: which ones are offered, the step order, and what the typed text means", () => {
  const ms = [{ name: null, layout: "ready" }, { name: "pi", layout: "ready" }, { name: "off", layout: "unavailable" }, { name: "nas", layout: "ready" }];
  assert.deepEqual(remoteMachines(ms), ["pi", "nas"], "not this computer, not one whose layout is unavailable");
  assert.equal(nextMachine(["pi", "nas"], null), "pi");
  assert.equal(nextMachine(["pi", "nas"], "pi"), "nas");
  assert.equal(nextMachine(["pi", "nas"], "nas"), null, "round to this computer");
  assert.equal(nextMachine(["pi"], "gone"), null, "a machine that left steps to this computer");
  assert.deepEqual(remoteProject(" web "), { name: "web", folder: null }, "a name starts in that machine's home");
  assert.deepEqual(remoteProject("/srv/web/"), { name: "web", folder: "/srv/web" });
  assert.deepEqual(remoteProject("~/code/api"), { name: "api", folder: "~/code/api" });
  assert.deepEqual(remoteProject("~web"), { name: "~web", folder: null }, "only ~ and ~/… are a path");
});

/** A new-project row on machine "pi", submitted with `text`; the space shows up when `appears`. */
async function remoteProjectRow(text, { appears = true } = {}) {
  world({ machines: [{ name: null, layout: "ready" }, { name: "pi", layout: "ready" }] });
  H.exec = (cmd) => (cmd === "sh" ? { code: 0, stdout: "/home/u" } : { code: 0, stdout: "" });
  const c = cx();
  c.sleep = async () => { const made = H.calls.find((x) => x[0] === "run" && x[1] === "space.new")?.[2]; if (appears && made && !H.spaces.some((s) => s.id === "pi/new")) H.spaces.push(space("pi/new", made.name, made.folder ?? "", { machine: made.machine })); };
  const t = new Tree(); t.init({}, c);
  t.askProject("design", c);
  byId(t.render(c), "tree-project-machine").handlers.on_mouse_down[0]({ button: "left" }, c);
  const tree = t.render(c);
  await t.newProject(text, "design", c);
  await new Promise((r) => setImmediate(r));
  return { t, tree, made: H.calls.find((x) => x[0] === "run" && x[1] === "space.new")?.[2] };
}

test("new project on another machine: opens there, ~ is that machine's home, files under the department", async () => {
  let r = await remoteProjectRow("~/code/api");
  assert.deepEqual(r.made, { name: "api", focus: true, machine: "pi", folder: "/home/u/code/api" });
  assert.ok(H.calls.some((c) => c[0] === "exec" && c[1] === "sh" && c[3]?.on === "pi"), "home is asked of that machine");
  assert.equal(H.shared["hq.org"].assign["pi/new"], "design");
  assert.ok(!byId(r.tree, "tree-project-folder"), "the local folder picker is not offered for another machine");
  r = await remoteProjectRow("web");
  assert.deepEqual(r.made, { name: "web", focus: true, machine: "pi" }, "a name: no folder, so that machine's home");
  assert.ok(!H.calls.some((c) => c[0] === "notify"));
  r = await remoteProjectRow("/srv/x", { appears: false });
  assert.ok(H.calls.some((c) => c[0] === "notify" && c[1].level === "error"), "a space that never shows up is reported");
});

test("new project here: still this computer in ~/Development; no machine row without another machine", async () => {
  world({ machines: [] }); // world() keeps what an earlier test put on H
  const c = cx(), t = new Tree(); t.init({}, c);
  t.askProject("design", c);
  const tree = t.render(c);
  assert.ok(!byId(tree, "tree-project-machine") && byId(tree, "tree-project-folder"));
  t.newProject("web", "design", c);
  assert.deepEqual(H.calls.find((x) => x[0] === "run" && x[1] === "space.new")[2], { name: "web", focus: true, machine: "", folder: "/tmp/Development" });
});

test("machine step: the row survives the input's blur in either order; a machine that left opens nothing here", () => {
  world({ machines: [{ name: null, layout: "ready" }, { name: "pi", layout: "ready" }] });
  const later = [], c = { ...cx(), timer: { every() {}, after: (_ms, fn) => later.push(fn) } };
  const t = new Tree(); t.init({}, c);
  const press = () => byId(t.render(c), "tree-project-machine").handlers.on_mouse_down[0]({ button: "left" }, c);
  const blur = () => { if (t.projectDept) t.projectDept = null; }; // what the input's blur handler does
  const settle = () => { later.splice(0).forEach((fn) => fn(c)); };
  t.askProject("design", c); settle();
  press(); blur(); settle();
  assert.equal(t.projectDept, "design", "press, then blur: reopened");
  assert.equal(t.projectMachine, "pi");
  // The other order: the press lands on the row as drawn before the blur closed it.
  const drawn = t.render(c); blur();
  byId(drawn, "tree-project-machine").handlers.on_mouse_down[0]({ button: "left" }, c); settle();
  assert.equal(t.projectDept, "design", "blur, then press: reopened too");
  assert.equal(t.projectMachine, null, "stepped round to this computer");

  t.projectMachine = "pi"; H.machines = [{ name: null, layout: "ready" }]; H.calls = [];
  t.newProject("~/code/api", "design", c);
  assert.ok(!H.calls.some((x) => x[0] === "run"), "nothing opens on this computer");
  assert.ok(H.calls.some((x) => x[0] === "notify" && x[1].level === "error"));
  t.projectMachine = "pi"; t.askProject("design", c);
  assert.equal(t.projectMachine, null, "opening the row drops a machine that left");
});
