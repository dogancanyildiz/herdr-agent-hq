import { test } from "node:test";
import assert from "node:assert/strict";
import { activeMs, claimReset, creditRows, limitRows, logQuota, parseCredits, parseLog, riskiest, sweepCredits, useCredit, verdict } from "./limits.js";

const HOUR = 3600e3, DAY = 24 * HOUR, T = new Date(2026, 11, 14, 12).getTime(); // a Monday noon
const weekly = (used, left = 3.5 * DAY, extra = {}) => ({ id: "weekly", used, duration_ms: 7 * DAY, resets_at: T + left, ...extra });
const quota = (at, limits, extra = {}) => ({ at, providers: [{ id: "claude", name: "Claude Code", ok: true, limits, ...extra }] });
const rows = (used, opts = {}) => limitRows(quota(T, [weekly(used)]), { now: T, ...opts });

test("quiet hours leave the active time, also past midnight", () => {
  const noon = T;
  assert.equal(activeMs(noon, noon + DAY, null), DAY);
  assert.equal(activeMs(noon, noon + DAY, { from: 0, to: 8 }), 16 * HOUR);
  assert.equal(activeMs(noon, noon + DAY, { from: 23, to: 7 }), 16 * HOUR);
  assert.equal(activeMs(noon - 11 * HOUR, noon, { from: 23, to: 7 }), 5 * HOUR);
  assert.equal(activeMs(noon, noon, { from: 0, to: 8 }), 0);
});

test("a pace over the limit names when it runs out; a used-up or fresh one is told apart", () => {
  const [over] = rows(80); // half the week, 80%
  assert.equal(over.forecast, 160); assert.equal(verdict(over), "over");
  assert.ok(Math.abs(over.outAt - (over.start + 7 * DAY * 0.625)) < 1000);
  assert.equal(verdict(rows(47)[0]), "edge"); assert.equal(verdict(rows(20)[0]), "fine"); assert.equal(rows(20)[0].outAt, null);
  assert.equal(verdict(rows(100)[0]), "out");
  const [fresh] = limitRows(quota(T, [weekly(3, 6.9 * DAY)]), { now: T });
  assert.equal(fresh.forecast, null); assert.equal(verdict(fresh), "new");
  assert.equal(verdict(limitRows(quota(T, [{ id: "weekly_model", scope: "other_models", used: 0, duration_ms: 7 * DAY }]), { now: T })[0]), "unused");
});

test("quiet hours change the forecast, and not a 5-hour window's", () => {
  const start = new Date(2026, 11, 14, 0).getTime(), now = start + 8 * HOUR; // the quiet part of day one is just over
  const q = { at: now, providers: [{ id: "claude", ok: true, limits: [weekly(10, 0, { resets_at: start + 7 * DAY }), { id: "session", used: 40, duration_ms: 5 * HOUR, resets_at: now + 2.5 * HOUR }] }] };
  const [week, session] = limitRows(q, { now, quiet: { from: 0, to: 8 } });
  assert.equal(week.due, 0); assert.equal(Math.round(week.elapsed), 5);
  assert.equal(session.forecast, 80);
});

test("the riskiest limit is the fastest that still has something left", () => {
  const list = limitRows(quota(T, [weekly(100), weekly(40, 3.5 * DAY, { id: "weekly_model", scope: "Fable" }), { id: "session", used: 10, duration_ms: 5 * HOUR, resets_at: T + 2.5 * HOUR }]), { now: T });
  assert.equal(riskiest(list).scope, "Fable"); assert.equal(riskiest([]), null);
});

const EMPTY = parseLog(null);
const feed = (log, at, used, left = 3 * DAY, extra) => logQuota(log, { at, providers: [{ id: "claude", ok: true, limits: [{ id: "weekly", used, duration_ms: 7 * DAY, resets_at: T + left }], ...extra }] });

test("only changes are kept, and a stale or repeated reading adds nothing", () => {
  let log = feed(EMPTY, T, 10); log = feed(log, T + 1, 10); log = feed(log, T + 2, 12);
  assert.deepEqual(log.samples["claude:weekly:"].points, [[T, 10], [T + 2, 12]]);
  assert.equal(feed(log, T + 2, 50), log); assert.equal(logQuota(log, { at: T + 9, error: "x" }), log);
});

test("an early reset is seen; the ordinary one and a small correction are not", () => {
  const log = feed(EMPTY, T, 81);
  assert.deepEqual(feed(log, T + HOUR, 0).events, [{ at: T + HOUR, provider: "claude", type: "reset", limits: [{ id: "weekly", scope: null, from: 81, to: 0 }], by: null }]);
  assert.deepEqual(feed(log, T + HOUR, 78).events, []);
  const due = feed(feed(EMPTY, T, 81), T + 3 * DAY + 60e3, 2, 10 * DAY);
  assert.deepEqual(due.events, []); assert.deepEqual(due.samples["claude:weekly:"].points, [[T + 3 * DAY + 60e3, 2]]);
});

const credit = { id: "c1", provider: "claude", kind: "model", count: 2, expires: T + 2 * DAY };

test("spending a credit and the fall that follows make one event, in either order", () => {
  let s = useCredit([credit], feed(EMPTY, T, 81), "c1", T + 60e3);
  assert.equal(s.credits[0].count, 1); assert.equal(s.log.events[0].type, "used");
  const after = feed(s.log, T + 5 * 60e3, 0);
  assert.equal(after.events.length, 1); assert.equal(after.events[0].type, "reset"); assert.equal(after.events[0].by, "me");
  s = useCredit([credit], feed(feed(EMPTY, T, 81), T + HOUR, 0), "c1", T + 2 * HOUR);
  assert.equal(s.log.events.length, 1); assert.equal(s.log.events[0].by, "me");
});

test("claiming a reset as mine spends the credit that lapses first; everyone's spends none", () => {
  const log = feed(feed(EMPTY, T, 81), T + HOUR, 0), later = { ...credit, id: "c2", count: 1, expires: T + 9 * DAY };
  const mine = claimReset([later, credit], log, T + HOUR, "claude", "me");
  assert.deepEqual(mine.credits.map((c) => [c.id, c.count]), [["c2", 1], ["c1", 1]]);
  assert.deepEqual(claimReset([credit], log, T + HOUR, "claude", "all").credits, [credit]);
});

test("a credit warns once in its last three days and then lapses into the history", () => {
  const first = sweepCredits([credit], EMPTY, T);
  assert.equal(first.warn.length, 1); assert.equal(sweepCredits(first.credits, first.log, T + 1).warn.length, 0);
  const gone = sweepCredits(first.credits, EMPTY, T + 3 * DAY);
  assert.deepEqual(gone.credits, []); assert.equal(gone.log.events[0].type, "expired"); assert.equal(gone.log.events[0].count, 2);
});

test("credits the provider reports are tracked without anyone entering them", () => {
  const held = (n, at) => ({ reset_credits: { available: n, expires_at: [at] } });
  let log = feed(EMPTY, T, 60, 3 * DAY, held(1, T + DAY));
  assert.equal(feed(log, T + HOUR, 0, 3 * DAY, held(0, null)).events[0].by, "me");
  assert.equal(feed(log, T + 2 * DAY, 61, 3 * DAY, held(0, null)).events[0].type, "expired");
  assert.deepEqual(creditRows([credit], quota(T, [], held(1, T + DAY))).map((c) => c.auto), [true, false]);
});

test("broken saved values are read as nothing", () => {
  assert.deepEqual(parseCredits([{ id: "x" }, null, { ...credit, count: 0 }, credit]), [credit]); assert.deepEqual(parseCredits("x"), []);
  assert.deepEqual(parseLog([1]), { at: 0, samples: {}, events: [], held: null });
});

test("one reset never costs two credits", () => {
  const fell = feed(feed(EMPTY, T, 81), T + HOUR, 0);
  const mine = claimReset([credit], fell, T + HOUR, "claude", "me");
  assert.deepEqual(claimReset(mine.credits, mine.log, T + HOUR, "claude", "me"), { credits: mine.credits, log: mine.log }, "pressed twice");
  // Pressed hours after someone else's reset: a new one, which the fall that follows belongs to.
  const late = useCredit([credit], fell, "c1", T + 6 * HOUR);
  assert.deepEqual(late.log.events.map((e) => e.type), ["used", "reset"]); assert.equal(late.log.events[1].by, null);
  // The fall was seen only after three hours of sleep.
  const used = useCredit([credit], feed(EMPTY, T, 81), "c1", T + 60e3), seen = feed(used.log, T + 3 * HOUR, 0);
  assert.equal(seen.events.length, 2);
  const claimed = claimReset(used.credits, seen, T + 3 * HOUR, "claude", "me");
  assert.equal(claimed.credits[0].count, 1); assert.deepEqual(claimed.log.events.map((e) => [e.type, e.by]), [["reset", "me"]]);
  assert.equal(useCredit([{ ...credit, provider: "codex" }], fell, "c1", T + 2 * HOUR).log.events.length, 2, "another provider's reset");
});

test("a reset without a new reset time is seen, an old Codex log line is no evidence", () => {
  const log = feed(EMPTY, T, 81), bare = { at: T + HOUR, providers: [{ id: "claude", ok: true, limits: [{ id: "weekly", used: 0, duration_ms: 7 * DAY }] }] };
  const next = logQuota(log, bare);
  assert.equal(next.events[0].type, "reset"); assert.equal(feed(next, T + 2 * HOUR, 6, 7 * DAY).events.length, 1);
  assert.deepEqual(logQuota(log, { ...bare, at: T + 4 * DAY }).events, [], "it was due");
  assert.equal(feed(log, T + HOUR, 10, 3 * DAY, { stale: true }).events.length, 0);
});

test("the limits of what counts as an early reset", () => {
  assert.equal(feed(feed(EMPTY, T, 81), T + 3 * DAY - 30 * 60e3, 0).events.length, 1, "half an hour before it was due");
  assert.equal(feed(feed(EMPTY, T, 81), T + 3 * DAY - 5 * 60e3, 0, 10 * DAY).events.length, 0);
  assert.equal(feed(feed(EMPTY, T, 10), T + HOUR, 3).events.length, 1);
  let log = feed(feed(EMPTY, T, 10), T + HOUR, 12); log = feed(log, T + 3 * DAY - 5 * 60e3, 13);
  assert.equal(log.samples["claude:weekly:"].points.length, 3, "the chart keeps its line to the end");
});

test("the count that drops one reading after the fall makes no second event; a wrong clock does not freeze the record", () => {
  const held = (n) => ({ reset_credits: { available: n, expires_at: [T + 9 * DAY] } });
  const log = feed(feed(feed(EMPTY, T, 60, 3 * DAY, held(2)), T + HOUR, 0, 3 * DAY, held(2)), T + HOUR + 300e3, 0, 3 * DAY, held(1));
  assert.deepEqual(log.events.map((e) => [e.type, e.by]), [["reset", "me"]]);
  assert.equal(feed({ ...EMPTY, at: T + 40 * DAY }, T, 5).at, T);
});

test("two weekly windows that trade ids keep their own history", () => {
  const read = (at, gemini, other, geminiFirst) => ({ at, providers: [{ id: "agy", name: "Antigravity", ok: true, limits: [["gemini", gemini, geminiFirst], ["other_models", other, !geminiFirst]]
    .map(([scope, used, main]) => weekly(used, 3 * DAY, { id: main ? "weekly" : "weekly_model", scope })) }] });
  const log = logQuota(logQuota(parseLog(null), read(T, 70, 40, true)), read(T + HOUR, 0, 40, false));
  assert.deepEqual(log.events.map((e) => [e.type, e.limits.map((l) => [l.scope, l.from, l.to])]), [["reset", [["gemini", 70, 0]]]]);
});
