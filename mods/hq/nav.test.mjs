// The nav bar's git read across a mod reload, with Herdr and gpui replaced by test-stubs/. A reload ends the
// old copy's timers and makes a new Nav, so a test "reloads" by starting a fresh one.
import { test } from "node:test";
import assert from "node:assert/strict";
import { registerHooks } from "node:module";

const stubs = { herdr: "herdr.mjs", "gpui-kit": "gpui.mjs", "gpui-base": "gpui.mjs" };
registerHooks({ resolve: (spec, ctx, next) => stubs[spec] ? { url: new URL(`./test-stubs/${stubs[spec]}`, import.meta.url).href, shortCircuit: true } : next(spec, ctx) });
const H = (globalThis.__herdr = { shared: {}, spaces: [], agents: [], terminals: [], settings: { zoom: 1 }, calls: [] });
const { default: Nav } = await import("./nav.js");
const { walk } = await import("./test-stubs/gpui.mjs");

const GIT = {
  "rev-parse": "/r/acme\n",
  status: "# branch.head main\n# branch.upstream origin/main\n# branch.ab +0 -0\n",
  worktree: "worktree /r/acme\n",
  remote: "git@example.com:acme/acme.git\n", // not GitHub: no gh call
};
const reads = () => H.calls.filter((c) => c[0] === "exec" && c[2].includes("rev-parse")).length;
const settle = () => new Promise((r) => setImmediate(r));
const hasRepoChip = (nav) => [...walk(nav.render())].some((n) => n.props.id === "nav-repo");

function load() {
  const timers = [], nav = new Nav();
  const cx = { notify() {}, timer: { every: (ms, fn) => timers.push([ms, fn]) }, spawn: (fn) => fn(cx) };
  nav.init({}, cx);
  return { nav, tick: async () => { for (const [ms, fn] of timers) if (ms === 2000) fn(cx); await settle(); } };
}

test("nav: a reload while the window is hidden still reads git once, then waits until it shows", async () => {
  Object.assign(H, {
    shared: { "hq.lang": "en" }, calls: [], window: { visible: true },
    spaces: [{ id: "s1", active: true, tabs: [{ id: "t1", active: true }] }], panes: [{ tab: "t1", cwd: "/r/acme" }],
    exec: (_cmd, args) => ({ code: 0, stdout: GIT[args[2]], stderr: "" }),
  });
  const old = load();
  await settle();
  assert.ok(hasRepoChip(old.nav), "a clean start shows the chips");

  H.window = { visible: false }; H.calls = [];
  const { nav, tick } = load();
  await settle();
  assert.ok(hasRepoChip(nav), "the reloaded bar shows the chips though the window is hidden");
  assert.equal(reads(), 1);

  nav.readAt = 0; // a refresh is long due
  await tick();
  assert.equal(reads(), 1, "hidden: no refresh after the first read");
  H.window = { visible: true };
  await tick();
  assert.equal(reads(), 2, "shown again: refreshed");
});
