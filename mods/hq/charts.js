// Native charts: every shape is a GPUI path painted over a relative box, in percent
// coordinates so a chart follows its container without measuring it. No timers, no SVG files.
//
// Points are [x, y] with both in 0..1, origin bottom-left (y = 1 is the top of the box).

import { div, PathBuilder, Background } from "gpui-kit";
import { P } from "./kit.js";

const X = (v) => `${(Math.max(0, Math.min(1, v)) * 100).toFixed(2)}%`;
const Y = (v) => `${((1 - Math.max(0, Math.min(1, v))) * 100).toFixed(2)}%`;

const layer = (path, ink) => globalThis.window.paint_path(path, ink).absolute().top(0).left(0).size_full();
const ink = (color, opacity = 1) => (opacity < 1 ? Background.solid(color).opacity(opacity) : color);

// A box the layers below stack inside. Give it a height; width follows the parent.
export const plot = (height, ...layers) => div().relative().w_full().h(height).children(layers.filter(Boolean));

// Open polyline.
export function line(points, color, { width = 1.5, dash = null } = {}) {
  if (points.length < 2) return null;
  let b = PathBuilder.stroke(width);
  if (dash) b = b.dash_array(dash);
  b = b.move_to(X(points[0][0]), Y(points[0][1]));
  for (let i = 1; i < points.length; i++) b = b.line_to(X(points[i][0]), Y(points[i][1]));
  return layer(b.build(), color);
}

// Filled area between a polyline and a baseline (another polyline, or y = 0).
export function area(points, color, { opacity = 1, base = null } = {}) {
  if (points.length < 2) return null;
  const lower = base ? [...base].reverse() : [[points.at(-1)[0], 0], [points[0][0], 0]];
  let b = PathBuilder.fill().move_to(X(points[0][0]), Y(points[0][1]));
  for (let i = 1; i < points.length; i++) b = b.line_to(X(points[i][0]), Y(points[i][1]));
  for (const p of lower) b = b.line_to(X(p[0]), Y(p[1]));
  return layer(b.close().build(), ink(color, opacity));
}

// Stacked areas: `series` is [{ color, values: number[] }], all the same length, values
// already in the plot's unit; `max` is the value at the top of the box.
export function stackedAreas(series, max, { opacity = 0.85, x0 = 0, x1 = 1 } = {}) {
  const n = series[0]?.values.length ?? 0;
  if (n < 2) return [];
  const xs = Array.from({ length: n }, (_, i) => x0 + ((x1 - x0) * i) / (n - 1));
  let below = xs.map((x) => [x, 0]);
  const out = [];
  for (const s of series) {
    const top = xs.map((x, i) => [x, below[i][1] + s.values[i] / max]);
    out.push(area(top, s.color, { opacity, base: below }));
    below = top;
  }
  return out;
}

// Horizontal grid lines at the given 0..1 heights.
export const grid = (levels, color = P.line) => levels.map((v) => line([[0, v], [1, v]], color, { width: 1 }));

// Diagonal hatching for "projected" regions; place inside a relative parent.
export const hatch = (color = P.yellow) => {
  const rect = PathBuilder.fill().move_to("0%", "0%").line_to("100%", "0%").line_to("100%", "100%").line_to("0%", "100%").close().build();
  return layer(rect, Background.pattern_slash(color, 2, 6));
};

// Ring gauge, pixel sized. `value` 0..100.
export function ring(value, color, { size = 64, stroke = 8, track = P.bg } = {}) {
  const r = (size - stroke) / 2, c = size / 2;
  const at = (deg) => [c + r * Math.cos(((deg - 90) * Math.PI) / 180), c + r * Math.sin(((deg - 90) * Math.PI) / 180)];
  const arc = (from, to) => {
    const [x0, y0] = at(from), [x1, y1] = at(to);
    return PathBuilder.stroke(stroke).move_to(x0, y0).arc_to(r, r, 0, to - from > 180, true, x1, y1).build();
  };
  const v = Math.max(0, Math.min(100, value ?? 0));
  const paint = (path, colour) => globalThis.window.paint_path(path, colour).absolute().top(0).left(0).w(size).h(size);
  return div().relative().w(size).h(size).flex_none()
    .child(paint(arc(0, 179.9), track)).child(paint(arc(180, 359.9), track))
    .when(v > 0, (el) => el.child(paint(arc(0, Math.min(v * 3.6, 179.9)), color)))
    .when(v > 50, (el) => el.child(paint(arc(180, Math.min(v * 3.6, 359.9)), color)));
}

// Vertical stacked bars: `columns` is [{ label, parts: [{ color, value }] }].
export function stackedBars(columns, max, height = 150) {
  return div().flex().items_end().gap(8).h(height).w_full().children(
    columns.map((c) =>
      div().flex().flex_col().justify_end().flex_1().h_full().children(
        c.parts.map((p) => div().w_full().h(`${(100 * p.value) / max}%`).bg(p.color)),
      ),
    ),
  );
}

// A tiny trend line for table rows.
export const spark = (values, color, { w = 64, h = 14 } = {}) => {
  const max = Math.max(...values, 1), n = values.length;
  return div().relative().w(w).h(h).flex_none().child(line(values.map((v, i) => [n > 1 ? i / (n - 1) : 0, 0.1 + (0.8 * v) / max]), color, { width: 1.3 }));
};
