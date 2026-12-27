import { test } from "node:test";
import assert from "node:assert/strict";
import { dayKey, recordWaits, waitTotals } from "./waits.js";

const noon = new Date(2026, 11, 20, 12).getTime(), S = 1000, key = dayKey(noon);
const agent = (status, since = 0, space_name = "shop", address = "a1") => ({ address, space_name, status, since });

test("the first sample only starts the clock; the next ones add working and waiting time", () => {
  let r = recordWaits(null, [agent("working")], noon);
  assert.equal(waitTotals(r, ["shop"]), null);
  r = recordWaits(r, [agent("working")], noon + 30 * S);
  r = recordWaits(r, [agent("blocked", noon + 40 * S), agent("idle", 0, "shop", "a2")], noon + 60 * S);
  r = recordWaits(r, [agent("blocked", noon + 40 * S)], noon + 90 * S);
  assert.deepEqual(r.days[key].shop, { working: 30 * S, blocked: 50 * S, longest: 50 * S });
});

test("a gap over 90 s is not counted, one of 90 s is; a clock set back adds nothing", () => {
  const r = recordWaits(null, [agent("working")], noon);
  assert.deepEqual(recordWaits(r, [agent("working")], noon + 91 * S).days, { });
  assert.equal(recordWaits(r, [agent("working")], noon + 90 * S).days[key].shop.working, 90 * S);
  assert.deepEqual(recordWaits(r, [agent("working")], noon - 30 * S).days, {});
});

test("a new wait starts its own length; the longest one stays", () => {
  let r = recordWaits(null, [agent("blocked")], noon);
  r = recordWaits(r, [agent("blocked")], noon + 60 * S);
  r = recordWaits(r, [agent("blocked", noon + 70 * S)], noon + 90 * S);
  assert.deepEqual(r.days[key].shop, { working: 0, blocked: 80 * S, longest: 60 * S });
  assert.deepEqual(r.open, { a1: 20 * S });
  assert.deepEqual(recordWaits(r, [], noon + 120 * S).open, {});
});

test("an interval over midnight is split between the days, and the wait runs on", () => {
  const night = new Date(2026, 11, 21).getTime();
  const r = recordWaits(recordWaits(null, [agent("blocked")], night - 20 * S), [agent("blocked")], night + 10 * S);
  assert.deepEqual(r.days[key].shop, { working: 0, blocked: 20 * S, longest: 20 * S });
  assert.deepEqual(r.days["2026-12-21"].shop, { working: 0, blocked: 10 * S, longest: 30 * S });
});

test("days older than 14 are dropped, the input is left alone, only names and numbers are kept", () => {
  const slot = { working: 1, blocked: 1, longest: 1 };
  const prev = { at: noon, open: {}, days: { "2026-12-06": { shop: slot }, "2026-12-07": { shop: slot }, [key]: { shop: slot } } }, before = JSON.stringify(prev);
  const r = recordWaits(prev, [{ ...agent("working"), title: "secret title" }], noon + 30 * S);
  assert.deepEqual(Object.keys(r.days), ["2026-12-07", key]);
  assert.equal(JSON.stringify(prev), before);
  assert.ok(!JSON.stringify(r).includes("secret"));
});

test("totals add a project's spaces and take the longest wait", () => {
  const days = { a: { x: { working: 10, blocked: 5, longest: 5 }, y: { working: 1, blocked: 9, longest: 9 } }, b: { x: { working: 2, blocked: 1, longest: 1 }, z: { working: 99, blocked: 0, longest: 0 } } };
  assert.deepEqual(waitTotals({ days }, ["x", "y"]), { working: 13, blocked: 15, longest: 9 });
  assert.equal(waitTotals(null, ["x"]), null);
});
