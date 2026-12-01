import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";

const source = fs.readFileSync(new URL("./data.js", import.meta.url), "utf8");
function method(name, nextName = "") {
  const start = Math.max(source.indexOf(`  ${name}(`), source.indexOf(`  async ${name}(`));
  assert.ok(start >= 0, `${name} method missing`);
  const bodyStart = source.indexOf("{", start) + 1;
  const end = nextName ? Math.max(source.indexOf(`\n  ${nextName}(`, bodyStart), source.indexOf(`\n  async ${nextName}(`, bodyStart)) : source.indexOf("\n  }\n\n  enqueue(", bodyStart);
  assert.ok(end > bodyStart, `${name} method end missing`);
  return source.slice(bodyStart, end).replace(/\n  }\s*$/, "");
}
const fn = (args, params, body, isAsync = false) => new Function(...args, `return ${isAsync ? "async " : ""}function(${params}) { ${body} }`);

test("Data.publish calls withTouchOk and stores successful timestamps", () => {
  const body = method("publish", "enqueue");
  const writes = [], saved = [];
  const publish = fn(["shared", "setShared", "Date", "publishDecision", "withTouchOk", "saveLastOkAt", "HOLD_MS"], "key, value", body)(
    () => false, (k, v) => writes.push([k, v]), { now: () => 1_000_000 }, () => ({ write: true, touchOk: true }),
    (map, key, ok, now) => ({ ...map, [key]: ok ? now : map[key] }), (v) => saved.push(v), 900_000);
  const ctx = { lastOkAt: { "hq.x": 1 } };
  publish.call(ctx, "hq.x", { value: 2 });
  assert.equal(ctx.lastOkAt["hq.x"], 1_000_000); // fixed clock: a real Date.now() can tick between calls
  assert.deepEqual(saved, [ctx.lastOkAt]);
  assert.equal(writes.length, 1);
});

test("Data.collectTokens passes quota windows from the live shared value", async () => {
  const body = method("collectTokens", "collectOps");
  let args, published;
  const collectTokens = fn(["shared", "liveSpaceFolders", "weeklyWindows", "exec", "Date"], "cx, job", body, true)(
    (key) => ({ "hq.range": "7d", "hq.quota": { providers: [{ id: "codex" }] } })[key],
    () => [{ name: "repo", folders: ["/repo"] }], (quota) => ({ codex: { start: 10, end: 20 } }),
    async (_cmd, argv) => { args = argv; return { stdout: '{"ok":true}' }; }, Date);
  const ctx = { helper: () => "/helper/tokens.py", publish: (key, value) => { published = [key, value]; } };
  await collectTokens.call(ctx, null, { key: "tokens", script: "tokens.py", timeout: 50 });
  assert.deepEqual(JSON.parse(args[4]), { codex: { start: 10, end: 20 } });
  assert.deepEqual(published, ["hq.tokens", { ok: true }]);
});

test("Data.init loads the saved lastOkAt payload", () => {
  assert.match(source, /this\.lastOkAt = loadLastOkAt\(\);/);
  const body = source.match(/function loadLastOkAt\(\) \{([\s\S]*?)\n\}/)?.[1];
  assert.ok(body, "loadLastOkAt function missing");
  const load = new Function("localStorage", "parseLastOkAt", "LAST_OK_KEY", `return function() {${body}\n}`)(
    { getItem: (key) => key === "hq.lastOkAt" ? '{"hq.ops":42}' : null }, JSON.parse, "hq.lastOkAt");
  assert.deepEqual(load(), { "hq.ops": 42 });
});

test("Data.mergeMachine uses markFor for its history mark", () => {
  const body = method("mergeMachine", "countOnMachine");
  assert.match(body, /const mark = markFor\(snap\);/);
});

test("Data.collectOpsJobs keeps the prior schedule and timestamp after helper failure", async () => {
  const body = method("collectOpsJobs", "runOpsLocal");
  const previous = { jobs: [{ name: "nightly" }], at: 123 };
  const collect = fn(["exec", "JSON", "shared", "Date"], "", body, true)(async () => { throw new Error("helper failed"); }, JSON, () => previous, Date);
  const writes = [];
  await collect.call({ helper: () => "/helper/ops.py", publish: (...args) => writes.push(args) });
  assert.deepEqual(writes, []);
  assert.deepEqual(previous, { jobs: [{ name: "nightly" }], at: 123 });
});

test("Data.collectOps preserves jobs when refreshing machine data", async () => {
  const body = method("collectOps", "collectOpsJobs");
  const prevJobs = [{ name: "nightly", in_hours: 2 }];
  let value;
  const collect = fn(["loadOpsState", "machines", "shared", "saveOpsState", "Date"], "", body, true)(
    () => ({ machines: {} }), () => [], () => ({ jobs: prevJobs }), () => {}, Date);
  await collect.call({ runOpsLocal: async () => ({}), mergeMachine() {}, publish: (_key, v) => { value = v; } });
  assert.deepEqual(value.jobs, prevJobs);
});

test("Data.collectOps leaves jobs uncollected until the first successful collection", async () => {
  const body = method("collectOps", "collectOpsJobs");
  let value;
  const collect = fn(["loadOpsState", "machines", "shared", "saveOpsState", "Date"], "", body, true)(
    () => ({ machines: {} }), () => [], () => undefined, () => {}, Date);
  await collect.call({ runOpsLocal: async () => ({}), mergeMachine() {}, publish: (_key, v) => { value = v; } });
  assert.equal(Object.hasOwn(value, "jobs"), false);
});
