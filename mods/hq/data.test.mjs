import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";

const src = fs.readFileSync(new URL("./data.js", import.meta.url), "utf8");
const start = src.indexOf("// <pure>");
const end = src.indexOf("// </pure>");
assert.ok(start >= 0 && end > start, "pure helpers markers missing in data.js");
const pure = src.slice(start + "// <pure>".length, end);
const tmp = path.join(os.tmpdir(), `hq-data-pure-${process.pid}.mjs`);
fs.writeFileSync(tmp, pure);
const {
  worseStatus,
  applyHistSlice,
  applyCpuMinute,
  publishDecision,
  HOLD_MS,
  withTouchOk,
  parseLastOkAt,
  markFor,
  migrateOpsHistory,
  weeklyWindows,
  updateDue,
  keepProjects,
} = await import(pathToFileURL(tmp).href);
try { fs.unlinkSync(tmp); } catch {}

// weeklyOf from kit.js (do not modify kit.js — test-only extract)
const kitSrc = fs.readFileSync(new URL("./kit.js", import.meta.url), "utf8");
const woStart = kitSrc.indexOf("export const weeklyOf");
const woEnd = kitSrc.indexOf(";", woStart);
assert.ok(woStart >= 0 && woEnd > woStart, "weeklyOf export missing in kit.js");
const weeklyOfTmp = path.join(os.tmpdir(), `hq-weeklyof-${process.pid}.mjs`);
fs.writeFileSync(weeklyOfTmp, kitSrc.slice(woStart, woEnd + 1));
const { weeklyOf } = await import(pathToFileURL(weeklyOfTmp).href);
try { fs.unlinkSync(weeklyOfTmp); } catch {}

test("worseStatus ranks down > warn > ok", () => {
  assert.equal(worseStatus("ok", "warn"), "warn");
  assert.equal(worseStatus("warn", "down"), "down");
  assert.equal(worseStatus("down", "ok"), "down");
  assert.equal(worseStatus("gap", "ok"), "ok");
});

test("applyHistSlice keeps worst mark inside a 30-min bucket", () => {
  const t0 = 1_700_000_000_000;
  const slot = { history: [], histAt: 0 };
  applyHistSlice(slot, "ok", t0);
  applyHistSlice(slot, "warn", t0 + 60e3);
  applyHistSlice(slot, "ok", t0 + 120e3);
  assert.equal(slot.history[slot.history.length - 1], "warn");
  assert.equal(slot.history.length, 48);
});

test("applyHistSlice opens a new bucket after 30 minutes", () => {
  const t0 = 1_700_000_000_000;
  const slot = { history: [], histAt: 0 };
  applyHistSlice(slot, "ok", t0);
  applyHistSlice(slot, "down", t0 + 30 * 60e3);
  assert.equal(slot.history[slot.history.length - 1], "down");
  assert.equal(slot.history[slot.history.length - 2], "ok");
});

test("applyHistSlice records skipped buckets as gap even when full", () => {
  const t0 = 1_700_000_000_000;
  const slot = { history: [], histAt: 0 };
  applyHistSlice(slot, "ok", t0);
  // fill to capacity via same-bucket updates then jump 3 buckets
  applyHistSlice(slot, "warn", t0 + 3 * 30 * 60e3);
  const h = slot.history;
  assert.equal(h[h.length - 1], "warn");
  assert.equal(h[h.length - 2], "gap");
  assert.equal(h[h.length - 3], "gap");
  assert.equal(h[h.length - 4], "ok");
  assert.equal(h.length, 48);
});

test("applyHistSlice caps a 90-day gap to n and keeps length n", () => {
  const t0 = 1_700_000_000_000;
  const bucketMs = 30 * 60e3;
  const n = 48;
  const slot = { history: Array(n).fill("ok"), histAt: t0 };
  const origPush = Array.prototype.push;
  let pushes = 0;
  Array.prototype.push = function (...args) {
    pushes += args.length;
    return origPush.apply(this, args);
  };
  try {
    applyHistSlice(slot, "warn", t0 + 90 * 24 * 3600e3, n, bucketMs);
  } finally {
    Array.prototype.push = origPush;
  }
  assert.equal(slot.history.length, n);
  assert.equal(slot.history[slot.history.length - 1], "warn");
  assert.ok(slot.history.slice(0, -1).every((m) => m === "gap"));
  // without Math.min(gap, n) a 90-day jump would push ~4320 gaps
  assert.ok(pushes <= n + 1, `gap pushes not capped: ${pushes}`);
});

test("applyCpuMinute is one point per minute (max within minute)", () => {
  const t0 = 1_700_000_000_000;
  const slot = { cpu_series: [], cpuAt: 0 };
  applyCpuMinute(slot, 10, t0);
  applyCpuMinute(slot, 40, t0 + 10e3);
  applyCpuMinute(slot, 20, t0 + 20e3);
  assert.equal(slot.cpu_series[slot.cpu_series.length - 1], 40);
  applyCpuMinute(slot, 15, t0 + 60e3);
  assert.equal(slot.cpu_series[slot.cpu_series.length - 1], 15);
  assert.equal(slot.cpu_series.length, 60);
});

test("applyCpuMinute inserts null for skipped minutes", () => {
  const t0 = 1_700_000_000_000;
  const slot = { cpu_series: [], cpuAt: 0 };
  applyCpuMinute(slot, 10, t0);
  applyCpuMinute(slot, 20, t0 + 3 * 60e3);
  const s = slot.cpu_series;
  assert.equal(s[s.length - 1], 20);
  assert.equal(s[s.length - 2], null);
  assert.equal(s[s.length - 3], null);
  assert.equal(s[s.length - 4], 10);
});

test("applyCpuMinute caps a long gap to n", () => {
  const t0 = 1_700_000_000_000;
  const n = 60;
  const slot = { cpu_series: Array(n).fill(1), cpuAt: t0 };
  const origPush = Array.prototype.push;
  let pushes = 0;
  Array.prototype.push = function (...args) {
    pushes += args.length;
    return origPush.apply(this, args);
  };
  try {
    applyCpuMinute(slot, 50, t0 + 90 * 24 * 3600e3, n);
  } finally {
    Array.prototype.push = origPush;
  }
  assert.equal(slot.cpu_series.length, n);
  assert.equal(slot.cpu_series[slot.cpu_series.length - 1], 50);
  assert.ok(slot.cpu_series.slice(0, -1).every((v) => v === null));
  assert.ok(pushes <= n + 1, `cpu gap pushes not capped: ${pushes}`);
});

test("HOLD_MS is 15 minutes and publishDecision uses it by default", () => {
  assert.equal(HOLD_MS, 15 * 60e3);
  const now = 1_000_000;
  const good = { at: 1, tokens: 1 };
  // 14 min — still hold (default holdMs)
  let d = publishDecision(good, { at: 3, error: "x" }, now - 14 * 60e3, now);
  assert.equal(d.write, false);
  assert.equal(d.touchOk, false);
  // exactly 15 min — write
  d = publishDecision(good, { at: 3, error: "x" }, now - 15 * 60e3, now);
  assert.equal(d.write, true);
  assert.equal(d.touchOk, false);
});

test("publishDecision refreshes lastOk on same body and holds errors 15 min", () => {
  const now = 1_000_000;
  const good = { at: 1, tokens: 1 };
  // same body still touches ok
  let d = publishDecision(good, { at: 2, tokens: 1 }, now - 1000, now);
  assert.equal(d.write, false);
  assert.equal(d.touchOk, true);
  // error within 15 min of last ok → hold
  d = publishDecision(good, { at: 3, error: "x" }, now - 60e3, now);
  assert.equal(d.write, false);
  assert.equal(d.touchOk, false);
  // error after 15 min → write
  d = publishDecision(good, { at: 3, error: "x" }, now - 16 * 60e3, now);
  assert.equal(d.write, true);
  assert.equal(d.touchOk, false);
  // new good body → write + touch
  d = publishDecision(good, { at: 4, tokens: 2 }, now - 1000, now);
  assert.equal(d.write, true);
  assert.equal(d.touchOk, true);
});

test("withTouchOk applies publishDecision.touchOk to the map", () => {
  const now = 5_000;
  const base = { "hq.quota": 1_000 };
  assert.deepEqual(withTouchOk(base, "hq.tokens", false, now), base);
  const next = withTouchOk(base, "hq.tokens", true, now);
  assert.equal(next["hq.tokens"], now);
  assert.equal(next["hq.quota"], 1_000);
  assert.notEqual(next, base);
});

test("parseLastOkAt loads map from localStorage JSON", () => {
  assert.deepEqual(parseLastOkAt(null), {});
  assert.deepEqual(parseLastOkAt(""), {});
  assert.deepEqual(parseLastOkAt("{"), {});
  assert.deepEqual(parseLastOkAt('{"hq.quota":123}'), { "hq.quota": 123 });
});

test("markFor marks unreachable snap as down", () => {
  assert.equal(markFor(null), "down");
  assert.equal(markFor({ error: "unreachable" }), "down");
  assert.equal(markFor({ cpu: 10, mem: 20, disk: 30 }), "ok");
  assert.equal(markFor({ cpu: 10, mem: 20, disk: 85 }), "warn");
  assert.equal(markFor({ cpu: 10, mem: 95, disk: 30 }), "warn");
  // null cpu alone is still online-capable (measurement miss)
  assert.equal(markFor({ cpu: null, mem: 20, disk: 30 }), "ok");
});

test("migrateOpsHistory preserves the old local machine series", () => {
  const legacy = { history: ["ok", "warn"], cpu_series: [12, 18], histAt: 10 };
  const state = migrateOpsHistory({ "bu Mac": legacy, remote: { history: ["down"] } });
  assert.deepEqual(state.thisComputer, legacy);
  assert.equal("bu Mac" in state, false);
  assert.deepEqual(state.remote.history, ["down"]);
});

test("updateDue skips a check younger than 6 h and runs once the gap has passed", () => {
  const gap = 6 * 3600e3;
  const now = 10_000_000;
  assert.equal(updateDue(null, now, gap), true);
  assert.equal(updateDue(now - 60 * 60e3, now, gap), false);
  assert.equal(updateDue(now - (gap - 11 * 60e3), now, gap), false);
  assert.equal(updateDue(now - (gap - 10 * 60e3), now, gap), true);
  assert.equal(updateDue(now - gap + 3000, now, gap), true);
  assert.equal(updateDue(now - gap, now, gap), true);
});

test("weeklyWindows uses role and duration_ms (30-day sample)", () => {
  const end = 1_700_000_000_000;
  const dur = 30 * 24 * 3600e3;
  const quota = {
    providers: [
      {
        id: "codex",
        ok: true,
        limits: [
          { id: "win_43200", role: "weekly", resets_at: end, duration_ms: dur, used: 40 },
        ],
      },
      {
        id: "claude",
        ok: true,
        limits: [
          { id: "weekly", role: "session", resets_at: end, duration_ms: 7 * 24 * 3600e3, used: 10 },
          { id: "win_x", role: "weekly", resets_at: end, duration_ms: 7 * 24 * 3600e3, used: 22 },
        ],
      },
      { id: "cursor", ok: false, limits: [] },
    ],
  };
  const w = weeklyWindows(quota);
  assert.equal(w.codex.start, end - dur);
  assert.equal(w.codex.end, end);
  assert.equal(w.codex.used, 40);
  assert.equal(w.claude.start, end - 7 * 24 * 3600e3);
  assert.equal(w.claude.used, 22);
  assert.equal(w.cursor, undefined);
});

test("weeklyOf prefers role weekly over id weekly", () => {
  const provider = {
    limits: [
      { id: "weekly", role: "session", used: 1 },
      { id: "win_43200", role: "weekly", used: 99 },
    ],
  };
  const w = weeklyOf(provider);
  assert.equal(w.id, "win_43200");
  assert.equal(w.used, 99);
});

test("what GitHub said last is kept while it cannot be reached, for a day at most", () => {
  const good = { at: 1000, projects: [{ id: "a", why: {}, ci: { ok: 1, done: 2 }, speed_h: 3, merged: { total: 4, fixed: 1 }, weeks: [4], tokens: { week: 1, per_pr: 9 }, order: { branches: 0, prs: 2 } }] };
  const blind = (at, why) => ({ at, projects: [{ id: "a", why: { ci: why, prs: why }, ci: null, speed_h: null, merged: null, weeks: null, tokens: { week: 5 }, order: { branches: 7, prs: null } }] });
  const first = keepProjects(good, blind(2000, "offline")), [p] = first.value.projects;
  assert.equal(first.late, true);
  assert.deepEqual(p, { ...good.projects[0], why: {}, kept_at: 1000, tokens: { week: 5, per_pr: 9 }, order: { branches: 7, prs: 2 } });
  assert.equal(keepProjects(first.value, blind(3000, "timeout")).value.projects[0].kept_at, 1000);
  assert.equal(keepProjects(first.value, blind(1000 + 24 * 3600e3, "offline")).value.projects[0].ci, null);
  const auth = keepProjects(good, blind(2000, "auth"));
  assert.equal(auth.late, false); assert.equal(auth.value.projects[0].ci, null);
  assert.deepEqual(keepProjects(null, blind(2000, "offline")).value.projects[0].merged, null);
  assert.deepEqual(keepProjects(first.value, good), { late: false, value: good });
});
