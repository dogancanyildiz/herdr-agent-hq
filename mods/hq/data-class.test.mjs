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

test("Data.publish renews the time of the boards that show their age, and only on a good read", () => {
  const run = (key, touchOk) => {
    const writes = [];
    fn(["shared", "setShared", "Date", "publishDecision", "withTouchOk", "saveLastOkAt", "HOLD_MS"], "key, value", method("publish", "enqueue"))(
      () => false, (k) => writes.push(k), Date, () => ({ write: false, touchOk }), (m) => m, () => {}, 1).call({}, key, {});
    return writes.length;
  };
  assert.deepEqual([run("hq.today", true), run("hq.orbit", true), run("hq.today", false), run("hq.quota", true)], [1, 1, 0, 0]);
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

test("update job is skipped while the last check is younger than 6 h", () => {
  const body = method("enqueue", "pump");
  const enqueue = fn(["shared", "Date", "updateDue"], "job, cx", body);
  const skipped = enqueue(() => 1_000, { now: () => 2_000 }, () => false);
  const ctx = { queue: [], pump() { this.pumped = true; } };
  skipped.call(ctx, { key: "update", every: 6 * 3600e3 }, {});
  assert.equal(ctx.queue.length, 0, "young check is not queued");
  skipped.call(ctx, { key: "quota", every: 1000 }, {});
  assert.equal(ctx.queue.length, 1, "other jobs are not held back");
  ctx.queue = [];
  const due = enqueue(() => undefined, { now: () => 2_000 }, () => true);
  due.call(ctx, { key: "update", every: 6 * 3600e3 }, {});
  assert.equal(ctx.queue.length, 1);
});

test("a successful update check records hq.updateAt", async () => {
  const body = method("collectScript", "collectTokens");
  const sets = [], tracked = [];
  const collect = fn(["exec", "JSON", "Date", "setShared"], "cx, job", body, true)(
    async () => ({ stdout: "{\"newer\":false,\"current\":\"v0.2.0\"}\n", stderr: "" }),
    JSON, { now: () => 50 }, (k, v) => sets.push([k, v]));
  await collect.call({ helper: () => "/h/update.py", publish() {} }, null, { key: "update", script: "update.py", timeout: 30 });
  assert.deepEqual(sets, [["hq.updateAt", 50]]);
  sets.length = 0;
  await collect.call({ helper: () => "/h/update.py", publish() {}, trackLimits: (q) => tracked.push(q) }, null, { key: "quota", script: "quota.py", timeout: 30 });
  assert.deepEqual(sets, []); assert.equal(tracked.length, 1);
});

test("a failed update check backs off 30 min and does not store a fresh stamp", async () => {
  const body = method("collectScript", "collectTokens");
  const sets = [], tracked = [];
  const every = 6 * 3600e3;
  const collect = fn(["exec", "JSON", "Date", "setShared"], "cx, job", body, true)(
    async () => ({ stdout: "{\"error\":\"offline\"}\n", stderr: "" }),
    JSON, { now: () => 50 }, (k, v) => sets.push([k, v]));
  await collect.call({ helper: () => "/h/update.py", publish() {} }, null, { key: "update", script: "update.py", every, timeout: 30 });
  assert.deepEqual(sets, [["hq.updateAt", 50 - every + 30 * 60e3]]);
  sets.length = 0;
  await collect.call({ helper: () => "/h/update.py", publish() {}, trackLimits: (q) => tracked.push(q) }, null, { key: "quota", script: "quota.py", every, timeout: 30 });
  assert.deepEqual(sets, []); assert.equal(tracked.length, 0);
});

test("Data.collectOps leaves jobs uncollected until the first successful collection", async () => {
  const body = method("collectOps", "collectOpsJobs");
  let value;
  const collect = fn(["loadOpsState", "machines", "shared", "saveOpsState", "Date"], "", body, true)(
    () => ({ machines: {} }), () => [], () => undefined, () => {}, Date);
  await collect.call({ runOpsLocal: async () => ({}), mergeMachine() {}, publish: (_key, v) => { value = v; } });
  assert.equal(Object.hasOwn(value, "jobs"), false);
});

test("the projects read waits for its half hour on a window show, unless it has found nothing yet", () => {
  const body = source.slice(source.indexOf("  enqueue(job, cx) {") + 20, source.indexOf("\n  }\n\n  pump("));
  const queued = (value, age, late) => {
    const ctx = { projectsLate: late, queue: [], lastOkAt: { "hq.projects": Date.now() - age }, pump() {} };
    fn(["shared", "updateDue"], "job, cx", body)((key) => (key === "hq.projects" ? value : null), (at, now, gap) => now - at >= gap).call(ctx, { key: "projects", every: 30 * 60e3 }, null);
    return ctx.queue.length;
  };
  const full = { projects: [{}] };
  assert.deepEqual([queued(full, 60e3), queued(full, 31 * 60e3), queued({ projects: [] }, 60e3), queued(null, 60e3), queued(full, 60e3, true)], [0, 1, 1, 1, 1]);
});

test("waits are sampled for local spaces only, and not in demo mode", () => {
  const body = method("sampleWaits", "publish"), writes = [];
  const run = (demo) => fn(["shared", "setShared", "localSpaces", "agents", "recordWaits"], "", body)(
    (key) => (key === "hq.demo" ? demo : { at: 1 }), (k, v) => writes.push([k, v]), () => [{ id: "s1" }],
    () => [{ address: "a", space: "s1" }, { address: "b", space: "far" }], (prev, list) => ({ prev, list })).call({});
  run(true);
  assert.deepEqual(writes, []);
  run(false);
  assert.deepEqual(writes, [["hq.waits", { prev: { at: 1 }, list: [{ address: "a", space: "s1" }] }]]);
});
