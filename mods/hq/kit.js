// Shared look and small builders for every HQ view. One palette (Ayu Dark),
// one type scale, so the six screens read as one product. Views import from here only.

import { div } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { shared, checking } from "herdr";
import { FIXTURES } from "./fixtures.js";
import { t, lang } from "./i18n/index.js";

// The one way a view reads board data: the fetcher's value, or the fixture while checking
// or in demo mode (shared("hq.demo") === true). Null means "not collected yet".
export const data = (key) => (checking() || shared("hq.demo") === true ? FIXTURES[key] : shared(key)) ?? null;

// Ayu Dark (ayu-theme/ayu-colors, themes/dark.yaml).
export const P = {
  bg: "#0b0e14", chrome: "#0d1017", panel: "#10141c", raised: "#141821", line: "#1b1f29", line2: "#2d3640",
  fg: "#bfbdb6", mut: "#8a9199", dim: "#5a6673", accent: "#e6b450",
  blue: "#59c2ff", green: "#aad94c", yellow: "#ffb454", red: "#f07178",
  peach: "#ff8f40", mauve: "#d2a6ff", teal: "#95e6cb", pink: "#f29668",
};

// Project colours, in the order projects are ranked. Assigned by index, never by name.
export const SERIES = [P.blue, P.peach, P.mauve, P.teal, P.pink, P.yellow];

export const STATUS = { working: P.blue, blocked: P.yellow, done: P.green, idle: P.line2 };
export const STATUS_TR = { working: t("status.working"), blocked: t("status.blocked"), done: t("status.done"), idle: t("status.idle") };

// Threshold colour for a 0..100 gauge (context, quota, disk).
export const heat = (pct) => (pct > 85 ? P.red : pct > 65 ? P.yellow : P.green);

// 2934953 -> "2,93M"; Turkish decimal comma.
export function num(n) {
  if (n == null || Number.isNaN(n)) return "—";
  const a = Math.abs(n);
  const tr = lang() === "tr";
  const f = (v, d) => v.toFixed(d).replace(".", tr ? "," : ".");
  if (a >= 1e9) return f(n / 1e9, 2) + (tr ? " Mr" : "B");
  if (a >= 1e6) return f(n / 1e6, 2) + "M";
  if (a >= 1e4) return f(n / 1e3, 1) + "K";
  return String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, tr ? "." : ",");
}
export const pct = (n, d = 0) => (n == null ? "—" : `${lang() === "tr" ? "%" : ""}${Number(n).toFixed(d).replace(".", lang() === "tr" ? "," : ".")}${lang() === "tr" ? "" : "%"}`);

// A provider's weekly-equivalent window: the limit the collector marked role "weekly"
// (a 30-day window stands in when a plan has no weekly one).
export const weeklyOf = (provider) =>
  (provider?.limits ?? []).find((l) => l.role === "weekly") ?? (provider?.limits ?? []).find((l) => l.id === "weekly") ?? null;

// Small caps label: section titles, axis labels, units.
export const cap = (text, color = P.dim) => div().text_size(10).text_color(color).child(String(text).toLocaleUpperCase(lang() === "tr" ? "tr" : "en"));

// A bordered panel with an optional title row. `right` is an element or a string.
export function card(title, right, ...children) {
  const head = h_flex().justify_between().items_center().mb(10)
    .child(cap(title, P.mut))
    .when(right != null, (el) => el.child(typeof right === "string" ? cap(right, P.mut) : right));
  return v_flex().bg(P.chrome).border(1).border_color(P.line).p(12).min_w(0)
    .when(title != null, (el) => el.child(head))
    .children(children.filter(Boolean));
}

// The big forecast sentence at the top of a board.
export const headline = (color, title, sub) =>
  h_flex().flex_1().min_w(0).gap(12)
    .child(div().w(4).min_h(44).flex_none().bg(color))
    .child(v_flex().min_w(0).child(div().text_size(22).font_semibold().text_color(P.fg).child(title)).child(div().text_color(P.mut).child(sub)));

// label ........ value, dashed underline like the mockup's rows.
export const row = (left, right) =>
  h_flex().justify_between().items_center().gap(10).py(4).border_b(1).border_color(P.line)
    .child(typeof left === "string" ? div().child(left) : left)
    .child(typeof right === "string" ? div().text_color(P.fg).child(right) : right);

// Horizontal 0..100 bar. `mark` (0..100) draws the elapsed-time tick.
export function bar(value, color = P.green, { h = 8, mark = null } = {}) {
  const v = Math.max(0, Math.min(100, value ?? 0));
  return div().relative().w_full().h(h).bg("#00000066").border(1).border_color(P.line)
    .child(div().absolute().left(0).top(0).h_full().w(`${v}%`).bg(color))
    .when(mark != null, (el) => el.child(div().absolute().top(-3).h(h + 4).w(2).left(`${mark}%`).bg(P.fg)));
}

export const swatch = (color, size = 9) => div().w(size).h(size).flex_none().bg(color);

// Shown by a view whose data has not arrived yet, or failed.
export const empty = (text) => div().size_full().flex().items_center().justify_center().text_color(P.dim).child(text);

// The frame every board view renders into: padding, scroll, panel background.
export const page = (...children) =>
  v_flex().id("hq-page").size_full().bg(P.panel).border(1).border_color(P.line).p(16).gap(12)
    .text_size(12).text_color(P.fg).overflow_y_scrollbar().children(children.filter(Boolean));
