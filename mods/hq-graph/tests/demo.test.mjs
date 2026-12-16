// Demo mode: the panel draws sample history and runs nothing; leaving it reads git again.
import assert from "node:assert/strict";
import { registerHooks } from "node:module";

const H = (globalThis.__graph = { shared: { "hq.demo": true }, calls: [] });
const data = (code) => `data:text/javascript,${encodeURIComponent(code)}`;
const herdr = data(`const H = globalThis.__graph;
const log = (name) => (...a) => { H.calls.push([name, ...a]); };
export const shared = (k) => H.shared[k], setShared = (k, v) => { H.shared[k] = v; };
export const spaces = () => [{ active: true, folder: "/real/repo", tabs: [] }], panes = () => H.panes ?? [], focused = () => null, layout = () => null;
export const exec = async (...a) => { H.calls.push(["exec", ...a]); H.onExec?.(); return { code: 1, stdout: "", stderr: "" }; };
export const knownAgents = async (...a) => { H.calls.push(["knownAgents", ...a]); return []; };
export const watchFolder = () => new Promise(() => {}), readTextFile = log("readTextFile");
export const theme = () => new Proxy({}, { get: () => "#000000" }), settings = () => ({ zoom: 1 }), updates = () => null, home = () => "/h", props = () => H.props ?? null;
export const openOverlay = log("openOverlay"), closeOverlay = log("closeOverlay"), notify = log("notify"), run = log("run");`);
// Every builder call returns the same node; children and handlers are kept for the test.
const gpui = data(`const node = () => { const n = { kids: [], on: {} }; const p = new Proxy(n, { get: (t, k) => k in t ? t[k] : k === "then" ? undefined : (...a) => {
  if (k === "child") t.kids.push(a[0]); else if (k === "children") t.kids.push(...a[0]); else if (k === "when") { if (a[0]) a[1](p); }
  else if (k === "id") t.id = a[0]; else if (k.startsWith("on_")) t.on[k] = a.at(-1); return p; } }); return p; };
export const div = node, svg = node, image = node, h_flex = node, v_flex = node;
export class View {}
export const PathBuilder = { stroke: node }, Scrollbar = { vertical: node }, InputState = {}, Input = {};
export const v_virtual_list = (_id, count, _h, _key, render) => { const list = node(); list.kids.push(...render({ start: 0, end: count }, {})); return list; };`);
const stubs = { herdr, "gpui-kit": gpui, "gpui-base": gpui };
registerHooks({ resolve: (spec, ctx, next) => (stubs[spec] ? { url: stubs[spec], shortCircuit: true } : next(spec, ctx)) });
globalThis.window = { paint_path: () => new Proxy({}, { get: function get(_t, _k, p) { return () => p; } }) };

const { Graph } = await import("../graph.js");
const { Menu } = await import("../menu.js");
const { perform } = await import("../act.js");
const { demoFolder } = await import("../demo.js");
const { FIXTURES } = await import("../../hq/fixtures.js");

const later = [];
const cx = { notify() {}, stop_propagation() {}, focus_handle: () => ({ focus() {} }), write_to_clipboard() {}, open_url() {},
  timer: { every: (_ms, f) => later.push(f), after: (_ms, f) => later.push(f) }, spawn(f) { return f(this); } };
const text = (n) => (typeof n === "string" ? n : Array.isArray(n?.kids) ? n.kids.map(text).join(" ") : "");
const execs = () => H.calls.filter((c) => c[0] === "exec" || c[0] === "knownAgents");

// Panes in other folders: the read-ahead has something to read.
H.panes = [{ cwd: "/real/one", tab: "t" }, { cwd: "/real/two", tab: "t" }];
const graph = new Graph();
graph.init(cx);
later.forEach((f) => f(cx)); // the read-ahead and the 15 s re-read
const shown = text(graph.render(cx));
const top = FIXTURES["hq.demoGit"];
assert.equal(graph.current, top.branch);
assert.equal(graph.root, top.root);
assert.equal(graph.files.length, top.changes);
for (const s of [top.branch, "main", "v0.3.0", "Initial commit", "Merge pull request #9", "Uncommitted changes (3)"]) assert.ok(shown.includes(s), `not drawn: ${s}`);
assert.equal(graph.base.length, 12);
assert.equal(graph.base.filter((c) => c.parents.length > 1).length, 1);
const known = new Set(graph.base.map((c) => c.hash));
assert.ok(graph.base.every((c) => c.parents.every((p) => known.has(p))), "a parent is missing");
assert.equal(demoFolder({ all: false }).base.length, 9, "Current leaves out main's own commits");

// Details, diff, and every action.
for (const commit of graph.commits.slice(0, 2)) {
  graph.pick(commit, cx);
  assert.ok(graph.details.files.length > 0);
  graph.openDiff(commit, graph.details.files[0], cx);
  assert.equal(graph.diff.rows.length, 1);
  graph.render(cx);
}
graph.fetch(cx);
assert.ok(!graph.fetching, "a demo fetch started");
graph.checkout({ kind: "branch", name: "main" }, cx);
graph.checkout({ kind: "remote", name: "origin/new" }, cx);
graph.contextMenu(graph.commits[1].hash, {}, cx);
graph.refresh(cx);
assert.equal((await perform({ type: "checkout", name: "main" }, {}, graph.ctx)).ok, false);
H.props = { overlay: "o", ctx: graph.ctx, target: { kind: "commit", commit: graph.commits[1] } };
const menu = new Menu();
menu.init(cx);
for (let i = 0; i < menu.items.length; i++) menu.choose(i, cx);
// A Manygit read or Fetch all that was under way when demo mode came on.
await graph.readStatus("/w/a", null, () => false, cx);
graph.workspace = { root: "/w", repos: [{ path: "/w/a" }] };
graph.fetchEvery(cx);
graph.workspace = null;
assert.deepEqual(execs(), [], "demo mode ran a command");
assert.deepEqual(H.calls.filter((c) => c[0] === "openOverlay" || c[0] === "run"), [], "demo mode opened something");

// Leaving demo reads the real repository; entering again drops it.
H.shared["hq.demo"] = false;
graph.render(cx);
assert.ok(execs().some((c) => c[3]?.cwd === "/real/repo"), "the real repository isn't read");
await new Promise((r) => setImmediate(r));
H.shared["hq.demo"] = true;
H.calls.length = 0;
graph.render(cx);
assert.equal(graph.root, top.root);
assert.deepEqual(execs(), []);
// Demo mode coming on in the middle of a read-ahead stops it at the folder being read.
H.shared["hq.demo"] = false;
H.calls.length = 0;
H.onExec = () => { H.shared["hq.demo"] = true; };
graph.warm(cx);
await new Promise((r) => setImmediate(r));
assert.deepEqual([...new Set(execs().map((c) => c[3].cwd))], ["/real/one"]);
console.log("demo checks passed");
