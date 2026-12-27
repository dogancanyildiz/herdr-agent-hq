// The boards' figures: day columns with their average, a limit's run to its reset, the project hexagon.
// Each one says its reading in words on the figure; colour alone never carries it.
import { div, PathBuilder, Background } from "gpui-kit";
import { P, tint } from "./kit.js";
import { line } from "./charts.js";

const at = (v) => `${Math.max(0, Math.min(100, v))}%`;
const label = (text, color = P.mut) => div().absolute().text_size(12).text_color(color).whitespace_nowrap().child(text);

// Where the average line and the bars stand, 0..100 of the drawn height. The bars start at zero.
export function columnScale(values) {
  const max = Math.max(0, ...values), sum = values.reduce((a, b) => a + b, 0);
  return { max, peak: max > 0 ? values.indexOf(max) : -1, average: values.length ? sum / values.length : 0, heights: values.map((v) => (max > 0 ? (100 * v) / max : 0)) };
}

/**
 * One value per day (or week). `names`: the full label for the hover text; `ticks`: the short one under the bar,
 * "" for none. Only the highest bar and the last one ("now") stand out; the average has its own line and number.
 */
export function columns({ id, values, names, ticks = names, format, color = P.blue, height = 150, average }) {
  const s = columnScale(values), avg = s.max > 0 ? (100 * s.average) / s.max : 0;
  const bars = div().absolute().left(0).right(76).top(20).bottom(20).flex().items_end().gap(values.length > 14 ? 2 : 4).border_b(1).border_color(P.line2)
    .children(values.map((_v, i) => div().id(`${id}-${i}`).relative().flex_1().h_full().flex().flex_col().justify_end().tooltip(`${names[i]}: ${format(values[i])}`)
      .child(div().w_full().h(at(s.heights[i])).rounded_t(3).bg(i === values.length - 1 ? color : tint(color, "99")))
      .when(i === s.peak, (el) => el.child(label(format(values[i]), P.fg).font_semibold().bottom(at(s.heights[i])).when(i <= values.length / 2, (l) => l.left(0)).when(i > values.length / 2, (l) => l.right(0))))));
  // Painted: gpui draws no dashes on a single border side.
  const mean = div().absolute().left(0).right(76).top(20).bottom(20).child(line([[0, avg / 100], [1, avg / 100]], P.fg, { width: 1, dash: [3, 4] }));
  const side = div().absolute().right(0).w(70).top(20).bottom(20)
    .child(div().absolute().left(0).bottom(at(Math.min(avg, 82))).text_size(12).child(div().text_color(P.mut).child(average)).child(div().font_semibold().text_color(P.fg).child(format(s.average))));
  const under = div().absolute().left(0).right(76).bottom(0).h(16).flex().gap(values.length > 14 ? 2 : 4)
    .children(ticks.map((name, i) => div().flex_1().min_w(0).relative().h_full().when(Boolean(name), (el) => el.child(
      label(name, i === values.length - 1 ? P.fg : P.mut).when(values.length <= 14, (l) => l.left(0).right(0).text_center()).when(values.length > 14 && i === values.length - 1, (l) => l.right(0))))));
  return div().relative().w_full().h(height).child(bars).child(mean).child(side).child(under);
}

// Where a limit runs out if the pace holds: 0..100 of its period, or null when it lasts.
export function runsOutAt({ used, elapsed, forecast }) {
  if (used >= 100) return elapsed;
  if (!(forecast > 100) || !(elapsed < 100)) return null;
  return elapsed + ((100 - used) / (forecast - used)) * (100 - elapsed);
}

/**
 * A limit's period: what was used (solid), where the pace leads (dashed), the limit itself, and the part of the
 * period that would be left without any. `points`: [[elapsed %, used %]], may be empty. `ticks`: words, evenly spread.
 * `words`: { limit, now, end, gone } already translated. `out`: where it runs out, when the caller knows better.
 */
export function runway({ used, elapsed, forecast, points = [], ticks = [], words, color, height = 210, out = runsOutAt({ used, elapsed, forecast }) }) {
  const end = out == null ? [100, Math.min(100, forecast ?? used)] : [out, 100];
  const past = [...points.filter(([x]) => x < elapsed), [elapsed, used]].map(([x, y]) => [x / 100, y / 100]);
  const inner = div().absolute().left(42).right(6).top(22).bottom(22)
    .when(out != null && out < 100, (el) => el.child(div().absolute().left(at(out)).right(0).top(0).bottom(0).bg(tint(color, "22")).flex().justify_center().pt(24)
      .when(100 - out > 9, (box) => box.child(div().text_size(12).font_semibold().text_color(color).child(words.gone)))))
    .children([0, 50].map((v) => div().absolute().left(0).right(0).bottom(at(v)).border_t(1).border_color(P.line)))
    .child(div().absolute().left(0).right(0).top(0).border_t(2).border_color(P.fg))
    .child(line(past.length > 1 ? past : [[0, 0], ...past], color, { width: past.length > 1 ? 3 : 1.5 }))
    .when(forecast != null && elapsed < 100, (el) => el.child(line([[elapsed / 100, used / 100], [end[0] / 100, end[1] / 100]], color, { width: 2.5, dash: [7, 6] })))
    .child(div().absolute().left(at(elapsed)).bottom(at(used)).ml(-5).mb(-5).w(10).h(10).rounded(5).bg(color))
    .child(label(words.now, P.fg).font_semibold().bottom(at(used)).when(elapsed <= 70, (l) => l.left(at(elapsed)).ml(10).mb(-20)).when(elapsed > 70, (l) => l.right(at(100 - elapsed)).mr(10).mb(6)))
    .when(forecast != null, (el) => el.child(label(words.end, out == null ? P.fg : color).font_semibold().right(at(100 - end[0])).when(out != null, (l) => l.top(-19)).when(out == null, (l) => (end[1] > 82 ? l.top(at(100 - end[1])).mt(6) : l.bottom(at(end[1])).mb(6)))));
  const y = (v, text, color = P.mut) => label(text, color).left(0).w(36).text_right().bottom(at(v)).mb(-8);
  return div().relative().w_full().h(height).child(inner)
    .child(div().absolute().left(0).w(42).top(22).bottom(22).child(y(0, "0")).child(y(50, "50")).child(y(100, "100", P.fg)))
    .child(label(words.limit, P.fg).left(44).top(4))
    .child(div().absolute().left(42).right(6).bottom(0).h(16).flex().justify_between().children(ticks.map((text) => div().text_size(12).text_color(P.mut).child(text))));
}

// Corner i of a hexagon, first at the upper left, clockwise.
export const corner = (cx, cy, r, i) => { const a = ((-120 + i * 60) * Math.PI) / 180; return [cx + r * Math.cos(a), cy + r * Math.sin(a)]; };

// The shape alone. A null value (nothing measured yet) draws at the centre; the caller says so in words.
export function hexagon(values, { size = 44, color = P.accent, rings = 1, width = 1.6 } = {}) {
  const c = size / 2, r = c - 3;
  const poly = (radius, build) => { const pts = [0, 1, 2, 3, 4, 5].map((i) => corner(c, c, radius(i), i)); let b = build.move_to(...pts[0]); for (const p of pts.slice(1)) b = b.line_to(...p); return b.close().build(); };
  const paint = (path, ink) => globalThis.window.paint_path(path, ink).absolute().top(0).left(0).w(size).h(size);
  const own = (i) => (r * Math.max(0, Math.min(100, values[i] ?? 0))) / 100;
  return div().relative().w(size).h(size).flex_none()
    .children(Array.from({ length: rings }, (_, k) => paint(poly(() => (r * (k + 1)) / rings, PathBuilder.stroke(k + 1 === rings ? 1.4 : 0.8)), P.line2)))
    .child(paint(poly(own, PathBuilder.fill()), Background.solid(color).opacity(0.2)))
    .child(paint(poly(own, PathBuilder.stroke(width)), color));
}

