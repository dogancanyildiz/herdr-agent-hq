import { test } from "node:test";
import assert from "node:assert/strict";
import { budgetRatio, budgetScore, neediest, orderParts, orderScore, scoreProject, speedScore } from "./projectscore.js";

test("speed: an hour 100, a day 40, a week 0, log scale between", () => {
  assert.deepEqual([0, 0.2, 1, 24, 168, 900].map(speedScore), [100, 100, 100, 40, 0, 0]);
  assert.equal(speedScore(Math.sqrt(24)), 70);
  assert.equal(speedScore(Math.sqrt(24 * 168)), 20);
  assert.equal(speedScore(null), null);
});

test("budget: at its average 100, twice 40, three times 0; no earlier use is no score", () => {
  assert.deepEqual([0, 1, 1.5, 2, 2.5, 3, 8].map(budgetScore), [100, 100, 70, 40, 20, 0, 0]);
  assert.equal(budgetRatio({ week: 5, average: 0 }), null);
  assert.equal(budgetRatio({ week: 5, average: null }), null);
  assert.equal(budgetScore(budgetRatio(null)), null);
});

test("order: every part has its cost and its limit", () => {
  assert.equal(orderScore({ branches: 0, prs: 0, unreleased: 0, dirty: false }), 100);
  assert.equal(orderScore({ branches: 2, prs: 1, unreleased: 3, dirty: true }), 65);
  assert.equal(orderScore({ branches: 99, prs: 99, unreleased: 99, dirty: true }), 10);
  assert.equal(orderScore({ branches: 1, prs: null, unreleased: null, dirty: false }), 94);
  assert.equal(orderScore(null), null);
  assert.deepEqual(orderParts({ branches: 9, prs: 0, unreleased: 0, dirty: true }).map((p) => [p.key, p.n, p.cost]), [["branches", 9, 30], ["dirty", 1, 10]]);
});

test("a corner without data is null, not 0, and never the weakest", () => {
  const p = { spaces: ["x"], ci: null, speed_h: null, merged: { total: 0, fixed: 0 }, tokens: { week: 5, average: null }, order: { branches: 1 } };
  assert.deepEqual(scoreProject(p, null), { scores: [null, null, null, null, null, 94], low: 5, weak: 0 });
  assert.deepEqual(scoreProject({ spaces: [] }, null), { scores: [null, null, null, null, null, null], low: null, weak: 0 });
  const waits = { days: { d: { x: { working: 1, blocked: 3, longest: 2 } } } };
  const s = scoreProject({ ...p, ci: { ok: 0, done: 4 }, merged: { total: 4, fixed: 1 } }, waits);
  assert.deepEqual(s, { scores: [0, null, 75, 25, null, 94], low: 0, weak: 2 });
});

test("the neediest has the most weak corners, then the lowest one; none when nothing is weak", () => {
  const s = (scores) => { const known = scores.filter((v) => v != null); return { scores, low: known.length ? scores.indexOf(Math.min(...known)) : null, weak: known.filter((v) => v < 70).length }; };
  assert.equal(neediest([s([90]), s([10, 90]), s([60, 60])]), 2);
  assert.equal(neediest([s([60, 90]), s([10, 90])]), 1);
  assert.equal(neediest([s([null]), s([90])]), null);
});
