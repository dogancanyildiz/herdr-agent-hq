// The charts' line: a GPUI path painted over a relative box, in percent coordinates, so a chart follows its
// container without measuring it.
//
// Points are [x, y] with both in 0..1, origin bottom-left (y = 1 is the top of the box).

import { PathBuilder } from "gpui-kit";

const X = (v) => `${(Math.max(0, Math.min(1, v)) * 100).toFixed(2)}%`;
const Y = (v) => `${((1 - Math.max(0, Math.min(1, v))) * 100).toFixed(2)}%`;

const layer = (path, ink) => globalThis.window.paint_path(path, ink).absolute().top(0).left(0).size_full();

// Open polyline.
export function line(points, color, { width = 1.5, dash = null } = {}) {
  if (points.length < 2) return null;
  let b = PathBuilder.stroke(width);
  if (dash) b = b.dash_array(dash);
  b = b.move_to(X(points[0][0]), Y(points[0][1]));
  for (let i = 1; i < points.length; i++) b = b.line_to(X(points[i][0]), Y(points[i][1]));
  return layer(b.build(), color);
}
