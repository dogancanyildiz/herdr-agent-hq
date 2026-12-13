// The tab row's side-panel buttons: History appears only when the layout has the `graph` panel and
// toggles it like Files and Changes. Herdr and gpui are the recording doubles from mods/hq/test-stubs.
import { test } from "node:test";
import assert from "node:assert/strict";
import { registerHooks } from "node:module";

const stubs = { herdr: "herdr.mjs", "gpui-kit": "gpui.mjs", "gpui-base": "gpui.mjs" };
registerHooks({ resolve: (spec, ctx, next) => stubs[spec] ? { url: new URL(`../hq/test-stubs/${stubs[spec]}`, import.meta.url).href, shortCircuit: true } : next(spec, ctx) });
const H = (globalThis.__herdr = { shared: {}, spaces: [], agents: [], terminals: [], settings: { zoom: 1 }, calls: [] });
globalThis.localStorage ??= { getItem: () => null, setItem() {} };
const { default: Tabs } = await import("./main.js");
const { walk } = await import("../hq/test-stubs/gpui.mjs");

const cx = () => ({ notify() {}, stop_propagation() {}, timer: { after() {} } });
const tree = (kids, hidden = true, active = "files") => ({ id: "root", children: [{ id: "panel", hidden, children: [{ id: "panel-body", active, children: kids }] }] });
function draw(layout, lang = null) {
  H.layout = layout; H.calls = []; H.shared = lang ? { "hq.lang": lang } : {};
  H.spaces = [{ id: "s1", active: true, tabs: [{ id: "t1", active: true, name: "x", named: true }] }];
  const v = new Tabs(); v.init({}, cx());
  return { v, root: v.render(cx()) };
}
const byId = (root, id) => [...walk(root)].find((n) => n.props.id === id);

test("History shows only with a graph panel, in the person's language", () => {
  assert.equal(byId(draw(tree([{ id: "files" }, { id: "changes" }])).root, "panel-graph"), undefined);
  const btn = byId(draw(tree([{ id: "files" }, { id: "changes" }, { id: "graph" }]), "tr").root, "panel-graph");
  assert.ok(btn);
  assert.ok(btn.kids.includes("Geçmiş"));
  assert.ok(byId(draw(tree([{ id: "files" }, { id: "changes" }, { id: "graph" }])).root, "panel-graph").kids.includes("History"));
});

test("History opens the graph panel, and closes it when it is the one showing", () => {
  let { root } = draw(tree([{ id: "files" }, { id: "changes" }, { id: "graph" }]));
  byId(root, "panel-graph").handlers.on_click[0]({}, cx());
  assert.deepEqual(H.calls.filter((c) => c[0] === "run"), [["run", "layout.select", { stack: "panel-body", child: "graph" }], ["run", "layout.show", { id: "panel" }]]);
  ({ root } = draw(tree([{ id: "files" }, { id: "changes" }, { id: "graph" }], false, "graph")));
  byId(root, "panel-graph").handlers.on_click[0]({}, cx());
  assert.deepEqual(H.calls.filter((c) => c[0] === "run").at(-1), ["run", "layout.hide", { id: "panel" }]);
});
