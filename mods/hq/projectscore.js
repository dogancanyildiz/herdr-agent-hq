// A project's six corners, 0..100, outward is good. A corner nobody could measure is null: never 0, never the
// weakest. There is no combined score on purpose. Pure: no gpui, no herdr.
import { waitTotals } from "./waits.js";

// The hexagon's order, clockwise from the upper left.
export const AXES = ["test", "speed", "lasting", "autonomy", "budget", "order"];
export const WEAK = 70, BAD = 50;

const clamp = (v) => Math.max(0, Math.min(100, Math.round(v)));
const share = (part, all) => (all > 0 ? clamp((100 * part) / all) : null);

// Straight lines between [x, score] points, flat outside them.
function curve(x, points) {
  if (x == null || Number.isNaN(x)) return null;
  if (x <= points[0][0]) return points[0][1];
  for (let i = 1; i < points.length; i += 1) {
    const [x0, y0] = points[i - 1], [x1, y1] = points[i];
    if (x <= x1) return clamp(y0 + ((y1 - y0) * (x - x0)) / (x1 - x0));
  }
  return points.at(-1)[1];
}

// Median hours from first commit to merge: 1 h 100, a day 40, a week 0, on a log scale.
export const speedScore = (hours) => curve(hours == null ? null : Math.log(Math.max(1, hours)), [[0, 100], [Math.log(24), 40], [Math.log(168), 0]]);
// This week's tokens over the project's own earlier weekly average: 1x 100, 2x 40, 3x 0.
export const budgetScore = (ratio) => curve(ratio, [[1, 100], [2, 40], [3, 0]]);
export const budgetRatio = (tokens) => (tokens?.average > 0 ? tokens.week / tokens.average : null);

// What pulls "order" down: [{ key, n, cost }], only the parts that cost something.
export function orderParts(order) {
  return [["branches", 6, 30], ["prs", 10, 30], ["unreleased", 1, 20], ["dirty", 10, 10]]
    .map(([key, each, most]) => ({ key, n: Number(order?.[key] ?? 0), cost: Math.min(most, each * Number(order?.[key] ?? 0)) })).filter((p) => p.cost > 0);
}
export const orderScore = (order) => (order ? clamp(100 - orderParts(order).reduce((a, p) => a + p.cost, 0)) : null);

// A space with two repositories in it has one shared record: whose wait it was cannot be told.
export const waitsOf = (p, waits) => (p.mixed ? null : waitTotals(waits, p.spaces));

/** `p`: one hq.projects entry; `waits`: hq.waits. → { scores, low: weakest corner's index or null, weak: how many }. */
export function scoreProject(p, waits) {
  const w = waitsOf(p, waits);
  const scores = [
    share(p.ci?.ok, p.ci?.done), speedScore(p.speed_h), share(p.merged?.total - p.merged?.fixed, p.merged?.total),
    share(w?.working, w ? w.working + w.blocked : 0), budgetScore(budgetRatio(p.tokens)), orderScore(p.order),
  ];
  const known = scores.filter((v) => v != null);
  return { scores, low: known.length ? scores.indexOf(Math.min(...known)) : null, weak: known.filter((v) => v < WEAK).length };
}

/** The project that needs you most: the most weak corners, then the lowest one. Index, or null when none is weak. */
export function neediest(scored) {
  let best = null;
  scored.forEach((s, i) => {
    if (!s.weak) return;
    const b = scored[best];
    if (!b || s.weak > b.weak || (s.weak === b.weak && s.scores[s.low] < b.scores[b.low])) best = i;
  });
  return best;
}
