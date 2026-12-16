// "Send failure to agent" types into a real terminal, so it must ask first.
import { test } from "node:test";
import assert from "node:assert/strict";
import { registerHooks } from "node:module";

const stubs = { herdr: "herdr.mjs", "gpui-kit": "gpui.mjs", "gpui-base": "gpui.mjs" };
registerHooks({ resolve: (spec, ctx, next) => stubs[spec] ? { url: new URL(`./test-stubs/${stubs[spec]}`, import.meta.url).href, shortCircuit: true } : next(spec, ctx) });
const H = (globalThis.__herdr = { shared: {}, spaces: [], agents: [], terminals: [], settings: { zoom: 1 }, calls: [] });
const { PrPop } = await import("./prpop.js");
const { parsePr, parseRuns } = await import("./gh.js");
const { FIXTURES } = await import("./fixtures.js");
const { walk } = await import("./test-stubs/gpui.mjs");

const cx = () => ({ notify() {}, spawn(fn) { return fn(this); } });
const flush = async () => { for (let i = 0; i < 5; i += 1) await new Promise((r) => setImmediate(r)); };
const byId = (view, id) => [...walk(view.render(cx()))].find((n) => n.props.id === id);
const press = async (node) => { node.handlers.on_click[0]({}, cx()); await flush(); };
const click = async (view, id) => { const n = byId(view, id); assert.ok(n, `no element ${id}`); await press(n); };
const text = (view) => [...walk(view.render(cx()))].flatMap((n) => n.kids.filter((k) => typeof k === "string")).join("\n");
const sends = () => H.calls.filter((c) => c[0] === "hc");

function popup() {
  H.shared = {}; H.calls = [];
  H.panes = [{ pane: "p1", tab: "t1", terminal: "a1", cwd: "/r/acme", branch: "dev" }];
  H.agents = [{ address: "a1", app: "claude", space_name: "acme", tab_name: "fixer", status: "working" }];
  H.exec = () => ({ code: 0, stdout: "{}", stderr: "" });
  const v = new PrPop();
  v.init({ root: "/r/acme", branch: "dev", overlay: "ov", pr: parsePr(FIXTURES["hq.demoPr"]), runs: parseRuns(FIXTURES["hq.demoRuns"]) });
  return v;
}

test("one click only asks, naming the agent and the failed run; Send sends once", async () => {
  const v = popup();
  await click(v, "pr-send");
  assert.equal(H.calls.filter((c) => c[0] === "exec" || c[0] === "hc").length, 0);
  assert.equal(byId(v, "pr-send"), undefined, "the button became the confirm step");
  assert.match(text(v), /“test” to claude · acme\/fixer\?/);
  const yes = byId(v, "pr-send-yes");
  await press(yes);
  assert.equal(sends().length, 1);
  assert.equal(byId(v, "pr-send-yes"), undefined);
});

test("Cancel sends nothing and brings the button back", async () => {
  const v = popup();
  await click(v, "pr-send");
  await click(v, "pr-send-no");
  assert.equal(sends().length, 0);
  assert.equal(byId(v, "pr-send-yes"), undefined);
  assert.ok(byId(v, "pr-send"));
});

test("reopening the popup, a changed failure or a changed agent resets the confirm", async () => {
  const v = popup();
  await click(v, "pr-send");
  v.init(v.p);
  assert.equal(byId(v, "pr-send-yes"), undefined, "reopened");

  const w = popup();
  await click(w, "pr-send");
  const before = w.runs;
  w.runs = [{ ...before[0], id: 5000 }];
  assert.equal(byId(w, "pr-send-yes"), undefined, "another run failed");
  w.runs = before;
  assert.equal(byId(w, "pr-send-yes"), undefined, "does not come back");

  const a = popup();
  await click(a, "pr-send");
  H.agents = [{ ...H.agents[0], address: "a2" }];
  H.panes = [{ ...H.panes[0], terminal: "a2" }];
  assert.equal(byId(a, "pr-send-yes"), undefined, "another agent");
});

test("demo mode shows the confirm step and sends nothing", async () => {
  const v = popup();
  H.shared = { "hq.demo": true };
  v.init({ overlay: "ov" });
  await click(v, "pr-send");
  await click(v, "pr-send-yes");
  assert.deepEqual(H.calls.filter((c) => c[0] === "exec" || c[0] === "hc"), []);
});
