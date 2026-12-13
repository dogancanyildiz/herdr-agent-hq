// Drives the real branch switcher, sync menu and PR popup through their own click handlers, with Herdr
// and gpui replaced by recording doubles (test-stubs/), plus the nav bar's drop order.
import { test } from "node:test";
import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import fs from "node:fs";

const stubs = { herdr: "herdr.mjs", "gpui-kit": "gpui.mjs", "gpui-base": "gpui.mjs" };
registerHooks({ resolve: (spec, ctx, next) => stubs[spec] ? { url: new URL(`./test-stubs/${stubs[spec]}`, import.meta.url).href, shortCircuit: true } : next(spec, ctx) });
const H = (globalThis.__herdr = { shared: {}, spaces: [], agents: [], terminals: [], settings: { zoom: 1 }, calls: [] });
const { Branches, Sync, syncOrder } = await import("./gitpop.js");
const { PrPop } = await import("./prpop.js");
const { barLevel, historyPanel } = await import("./nav.js");
const { parsePr } = await import("./gh.js");
const { FIXTURES } = await import("./fixtures.js");
const { walk } = await import("./test-stubs/gpui.mjs");

const REFS = [
  ["refs/heads/main", "origin/main", "", 900, "*"],
  ["refs/heads/dev", "origin/dev", "[ahead 1]", 800, ""],
  ["refs/heads/feat", "", "", 700, ""],
  ["refs/remotes/origin/main", "", "", 900, ""],
  ["refs/remotes/origin/fix/ui", "", "", 600, ""],
].map((r) => r.join("\t")).join("\n");
const TREES = "worktree /r/acme\nHEAD 1\nbranch refs/heads/main\n\nworktree /r/wt/feat\nHEAD 2\nbranch refs/heads/feat\n";
const REFUSED = "error: Your local changes to the following files would be overwritten by checkout:\n\ta.js\nPlease commit your changes or stash them before you switch branches.\nAborting";

function world(extra = {}) {
  H.shared = {}; H.calls = []; H.props = null;
  H.spaces = [{ id: "pi/s1", machine: "pi", folder: "/r/acme", tabs: [{ id: "pi/t1" }] }, { id: "pi/s2", machine: "pi", folder: "/elsewhere", tabs: [{ id: "pi/t2" }] }];
  H.panes = [{ pane: "pi/p2", tab: "pi/t2", terminal: "pi/a2", cwd: "/r/wt/feat", branch: "feat" }, { pane: "pi/p1", tab: "pi/t1", terminal: "pi/a1", cwd: "/r/acme", branch: "dev" }];
  H.agents = [{ address: "pi/a2", app: "codex", space_name: "feat", status: "working" }, { address: "pi/a1", app: "claude", space_name: "acme", status: "working" }];
  H.switch = { code: 0, stdout: "", stderr: "" };
  H.exec = (cmd, args) => {
    if (cmd === "git" && args.includes("for-each-ref")) return { code: 0, stdout: REFS, stderr: "" };
    if (cmd === "git" && args.includes("worktree")) return { code: 0, stdout: TREES, stderr: "" };
    if (cmd === "git" && args[2] === "switch") return H.switch;
    if (cmd === "git" && args[2] === "status") return { code: 0, stdout: "# branch.head main\n# branch.upstream origin/main\n# branch.ab +2 -0\n", stderr: "" };
    return { code: 0, stdout: "", stderr: "" };
  };
  Object.assign(H, extra);
}
const P = { root: "/r/acme", machine: "pi", space: "pi/s1", repo: "acme", branch: "main", upstream: "origin/main", ahead: 0, behind: 0, changes: 2, overlay: "ov" };
const cx = () => ({ notify() {}, stop_propagation() {}, focus_handle: () => ({ focus() {} }), timer: { every() {}, after() {} }, spawn(fn) { return fn(this); }, sleep: async () => {} });
const flush = async () => { for (let i = 0; i < 5; i += 1) await new Promise((r) => setImmediate(r)); };
const byId = (tree, id) => [...walk(tree)].find((n) => n.props.id === id);
const click = async (view, id) => {
  const node = byId(view.render(cx()), id);
  assert.ok(node, `no element ${id}`);
  node.handlers.on_click[0]({}, cx());
  await flush();
};
const gitCalls = () => H.calls.filter((c) => c[0] === "exec" && c[1] === "git").map((c) => c[2].slice(2));
const writes = () => gitCalls().filter((a) => !["for-each-ref", "worktree", "status"].includes(a[0]));
const rowOf = (view, name) => `gb-l-${view.shown().local.findIndex((b) => b.name === name)}`;

async function branches(p = P) {
  const v = new Branches(); v.init(p, cx()); await flush();
  return v;
}

test("clicking a local branch runs git switch <b> on the space's machine, then closes and stamps the bar", async () => {
  world();
  const v = await branches();
  await click(v, rowOf(v, "dev"));
  const sw = H.calls.find((c) => c[0] === "exec" && c[2][2] === "switch");
  assert.deepEqual(sw.slice(1), ["git", ["-C", "/r/acme", "switch", "dev"], { on: "pi", timeout: 120000 }]);
  assert.ok(H.calls.some((c) => c[0] === "closeOverlay" && c[1] === "ov"));
  assert.ok(H.shared["hq.gitReq"]?.at > 0);
});

test("a branch checked out in another worktree selects that space and runs nothing", async () => {
  world();
  const v = await branches();
  const before = H.calls.filter((c) => c[0] === "exec").length;
  await click(v, rowOf(v, "feat"));
  assert.equal(H.calls.filter((c) => c[0] === "exec").length, before, "no command ran");
  assert.deepEqual(H.calls.find((c) => c[0] === "run"), ["run", "space.select", { id: "pi/s2" }]);
  // The row names the worktree and the agent working there.
  const row = byId(v.render(cx()), rowOf(v, "feat"));
  const text = [...walk(row)].flatMap((n) => n.kids.filter((k) => typeof k === "string"));
  assert.ok(text.includes("worktree") && text.some((s) => s.startsWith("codex")), text.join("|"));
});

test("the current branch's row does nothing; fetch runs at once and reads the list again, popup open", async () => {
  world();
  const v = await branches();
  await click(v, rowOf(v, "main"));
  assert.deepEqual(writes(), []);
  await click(v, "gb-fetch");
  assert.deepEqual(writes(), [["fetch", "--prune"]]);
  assert.equal(gitCalls().filter((a) => a[0] === "for-each-ref").length, 2);
  assert.ok(!H.calls.some((c) => c[0] === "closeOverlay"));
});

test("a switch refused for local changes shows git's text and offers stash; stash asks first, then stashes and switches", async () => {
  world();
  H.switch = { code: 1, stdout: "", stderr: REFUSED };
  const v = await branches();
  await click(v, rowOf(v, "dev"));
  assert.match(v.err, /would be overwritten/);
  assert.equal(byId(v.render(cx()), "gb-stash-yes"), undefined, "not yet asked");
  await click(v, "gb-stash-offer");
  assert.deepEqual(writes(), [["switch", "dev"]], "the offer only asks");
  H.switch = { code: 0, stdout: "", stderr: "" };
  await click(v, "gb-stash-yes");
  assert.deepEqual(writes(), [["switch", "dev"], ["stash", "push", "--include-untracked", "-m", "hq: before switching to dev"], ["switch", "dev"]]);
});

test("another refusal (not local changes) offers no stash", async () => {
  world();
  H.switch = { code: 128, stdout: "", stderr: "fatal: invalid reference: dev" };
  const v = await branches();
  await click(v, rowOf(v, "dev"));
  assert.equal(byId(v.render(cx()), "gb-stash-offer"), undefined);
});

test("a remote-only branch asks the local name before anything runs", async () => {
  world();
  const v = await branches();
  assert.deepEqual(v.shown().remote.map((r) => r.name), ["origin/fix/ui"]);
  await click(v, "gb-r-0");
  assert.deepEqual(writes(), []);
  assert.ok(byId(v.render(cx()), "gb-track-yes"));
});

test("typing a name nothing matches offers to create it; creating runs git switch -c", async () => {
  world();
  const v = await branches();
  v.setQuery("feat/new", cx());
  assert.ok(byId(v.render(cx()), "gb-create-offer"));
  await click(v, "gb-create-offer");
  assert.deepEqual(writes(), [["switch", "-c", "feat/new"]]);
  world();
  const w = await branches();
  w.setQuery("-d", cx());
  assert.equal(byId(w.render(cx()), "gb-create-offer"), undefined, "an option-like name is not offered");
});

test("demo mode: fixtures are drawn and no row or button runs anything", async () => {
  world({ shared: { "hq.demo": true } });
  const v = await branches({ overlay: "ov" });
  assert.ok(v.shown().local.length > 2);
  for (let i = 0; i < v.shown().local.length; i += 1) await click(v, `gb-l-${i}`);
  await click(v, "gb-r-0");
  const s = new Sync(); s.init({ overlay: "ov" });
  for (const id of ["gs-fetch", "gs-push", "gs-pull"]) { const n = byId(s.render(cx()), id); if (n?.handlers.on_click) { n.handlers.on_click[0]({}, cx()); await flush(); } }
  const pr = new PrPop(); pr.init({ overlay: "ov" });
  for (const id of ["pr-send", "pr-rerun", "pr-ready", "pr-merge", "pr-open"]) { const n = byId(pr.render(cx()), id); if (n?.handlers.on_click) { n.handlers.on_click[0]({}, cx()); await flush(); } }
  assert.deepEqual(H.calls.filter((c) => ["exec", "hc", "run", "openOverlay"].includes(c[0])), []);
});

test("sync: the first row follows ↑/↓; fetch runs at once, push asks first", async () => {
  assert.deepEqual(syncOrder({ upstream: "o/x", ahead: 2, behind: 0 })[0], "push");
  assert.deepEqual(syncOrder({ upstream: "o/x", ahead: 2, behind: 1 })[0], "pull");
  assert.deepEqual(syncOrder({ upstream: "o/x" })[0], "fetch");
  assert.deepEqual(syncOrder({ upstream: null })[0], "publish");
  world();
  const s = new Sync(); s.init({ ...P, ahead: 2 });
  await click(s, "gs-fetch");
  assert.deepEqual(writes(), [["fetch", "--prune"]]);
  await click(s, "gs-push");
  assert.deepEqual(writes(), [["fetch", "--prune"]], "push only asked");
  await click(s, "gs-push-yes");
  assert.deepEqual(writes(), [["fetch", "--prune"], ["push"]]);
  world();
  const pub = new Sync(); pub.init({ ...P, upstream: null, branch: "feat/x", publish: true });
  await click(pub, "gs-publish");
  await click(pub, "gs-publish-yes");
  assert.deepEqual(writes(), [["push", "-u", "origin", "feat/x"]]);
});

test("PR popup: the failure goes to this branch's agent as a log tail; no agent, no button", async () => {
  world();
  const raw = FIXTURES["hq.demoPr"];
  H.exec = (cmd, args) => (cmd === "gh" && args[1] === "view" ? { code: 0, stdout: `\x1b[31mboom\x1b[0m\r\nlast line\n\n`, stderr: "" } : { code: 0, stdout: "{}", stderr: "" });
  const pr = new PrPop(); pr.init({ ...P, branch: "dev", pr: parsePr(raw), runs: [] });
  await click(pr, "pr-send");
  const ghView = H.calls.find((c) => c[0] === "exec" && c[1] === "gh");
  assert.deepEqual(ghView.slice(1), ["gh", ["run", "view", "4242", "--log-failed"], { cwd: "/r/acme", on: "pi", timeout: 120000 }]);
  const sent = H.calls.find((c) => c[0] === "hc");
  assert.equal(sent[1][0], "send");
  assert.equal(sent[1][1], "pi/a1", "the agent on dev in this repo");
  assert.match(sent[1][2], /boom\nlast line\n```/);
  world();
  const none = new PrPop(); none.init({ ...P, branch: "nobody", pr: parsePr(raw), runs: [] });
  assert.equal(byId(none.render(cx()), "pr-send").handlers.on_click, undefined, "disabled without an agent");
});

test("nav bar drops quota, then CI, then labels, then PR as it narrows", () => {
  const parts = { fixed: 500, quota: 100, ci: 80, labels: 60, pr: 90 };
  assert.equal(barLevel(Infinity, parts), 0);
  assert.equal(barLevel(830, parts), 0);
  assert.equal(barLevel(829, parts), 1);
  assert.equal(barLevel(730, parts), 1);
  assert.equal(barLevel(729, parts), 2);
  assert.equal(barLevel(650, parts), 2);
  assert.equal(barLevel(649, parts), 3);
  assert.equal(barLevel(590, parts), 3);
  assert.equal(barLevel(589, parts), 4);
  assert.equal(barLevel(10, parts), 4);
  assert.equal(barLevel(500, { fixed: 400, quota: 0, ci: 0, labels: 0, pr: 0 }), 0);
});

test("every key the bar and popups use is in English and Turkish, built keys included", async () => {
  const { default: en } = await import("./i18n/en.js"), { default: tr } = await import("./i18n/tr.js");
  const src = ["nav.js", "gitpop.js", "prpop.js"].map((f) => fs.readFileSync(new URL(`./${f}`, import.meta.url), "utf8")).join("\n");
  const keys = [...src.matchAll(/\bt\("([^"]+)"/g)].map((m) => m[1]);
  const built = { "pr.why": ["none", "merged", "closed", "draft", "conflicts", "checksFailed", "checksPending", "changesRequested", "reviewRequired", "behind", "blocked", "unknown", "ready", "readyNoChecks"],
    "pr.state": ["open", "draft", "merged", "closed"], "nav.ci": ["ok", "fail", "run", "none"], "nav.gh": ["missing", "auth", "error"],
    "gitpop.done": ["push", "pull", "fetch", "stash", "publish"], "pr.done": ["ready", "draft", "rerun", "sent", "merged", "created"],
    "git.age": ["now", "m", "h", "d", "w"], "pr.method": ["merge", "squash", "rebase"], "pr.review": ["APPROVED", "CHANGES_REQUESTED", "REVIEW_REQUIRED", "none"] };
  for (const [prefix, ends] of Object.entries(built)) for (const e of ends) keys.push(`${prefix}.${e}`);
  for (const key of keys) assert.ok(key in en.strings && key in tr.strings, `missing translation: ${key}`);
});

test("repo chip opens the history panel, or Changes when the layout has none", () => {
  const tree = (kids) => ({ id: "root", children: [{ id: "panel", children: [{ id: "panel-body", children: kids }] }] });
  assert.equal(historyPanel(tree([{ id: "files" }, { id: "changes" }, { id: "graph" }])), "graph");
  assert.equal(historyPanel(tree([{ id: "files" }, { id: "changes" }])), "changes");
  assert.equal(historyPanel(null), "changes");
});
