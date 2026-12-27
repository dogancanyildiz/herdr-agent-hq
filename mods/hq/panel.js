// The boards' shared pieces: page, sentence at the top, boxes, tables, notes, buttons. One look for every board.
import { div } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { P } from "./kit.js";

export const board = (...children) =>
  v_flex().id("hq-page").size_full().overflow_y_scrollbar().bg(P.bg).p(20).gap(16).text_size(13).text_color(P.fg).children(children.filter(Boolean));

// What the board says, in one sentence; `sub` adds the next thing worth knowing.
export const says = (title, sub) => v_flex().flex_none().child(div().text_size(22).font_semibold().child(title)).when(Boolean(sub), (el) => el.child(div().mt(3).text_size(14).text_color(P.mut).child(sub)));

// A titled box. `note` sits beside the title, `right` (text or element) at the far end.
export const box = ({ title, note, right }, ...children) => v_flex().min_w(0).flex_none().bg(P.chrome).border(1).border_color(P.line).rounded(8).p(16)
  .when(Boolean(title), (el) => el.child(h_flex().gap(10).mb(10).items_center().child(div().flex_none().text_size(14).font_semibold().child(title))
    .child(div().flex_1().min_w(0).truncate().text_color(P.mut).child(note ?? ""))
    .when(right != null, (h) => h.child(typeof right === "string" ? div().flex_none().text_color(P.mut).child(right) : right))))
  .children(children.filter(Boolean));

// Boxes side by side; `weights` shares the width.
export const beside = (weights, ...boxes) => h_flex().flex_none().items_start().gap(16).children(boxes.map((b, i) => div().min_w(0).flex_basis(0).flex_grow(weights[i] ?? 1).child(b)));

// A table row; a cell is an element, or { w, right, child } for a fixed width.
export const line = (...cells) => h_flex().w_full().min_h(36).py(5).gap(12).items_center().border_t(1).border_color(P.line)
  .children(cells.filter((c) => c != null).map((c) => (c && c.child !== undefined && typeof c.child !== "function"
    ? div().when(c.w != null, (el) => el.w(c.w).flex_none()).when(c.w == null, (el) => el.flex_1().min_w(0)).when(c.right === true, (el) => el.text_right()).child(c.child)
    : c)));
export const strong = (text, color = P.fg) => div().font_semibold().text_color(color).truncate().child(text);
export const muted = (text) => div().text_color(P.mut).child(text);

// Wrapped text of at most `n` lines at `px` size; Herdr has no line clamp.
export const lines = (text, n, px = 13) => div().text_size(px).line_height(1.4).max_h(Math.ceil(px * 1.4) * n).overflow_hidden().child(text);

// 0..100; `mark` is where the bar should be by now.
export const meter = (value, color = P.blue, mark = null) => div().relative().w_full().h(10).rounded(5).bg(P.line)
  .child(div().absolute().left(0).top(0).h_full().rounded(5).w(`${Math.max(0, Math.min(100, value ?? 0))}%`).bg(color))
  .when(mark != null, (el) => el.child(div().absolute().top(-4).h(18).w(2).left(`${Math.min(100, mark)}%`).bg(P.fg)));

export const button = (id, text, act, { tip } = {}) => div().id(id).flex_none().px(11).py(4).border(1).border_color(P.line2).rounded(6).bg(P.panel).cursor_pointer()
  .hover((s) => s.border_color(P.accent)).when(Boolean(tip), (el) => el.tooltip(tip)).on_click(act).child(text);

// One of a few: [{ id, text }].
export const choice = (name, options, current, pick) => h_flex().flex_none().border(1).border_color(P.line2).rounded(6).overflow_hidden()
  .children(options.map((o) => div().id(`${name}-${o.id}`).px(10).py(4).cursor_pointer().text_color(o.id === current ? P.fg : P.mut)
    .when(o.id === current, (el) => el.bg(P.line).font_semibold()).on_click((_e, cx) => pick(o.id, cx)).child(o.text)));

// Something needs doing: a word, a sentence, and the buttons that do it.
export const notice = (word, text, ...buttons) => h_flex().flex_none().gap(12).items_center().px(14).py(10).bg(P.chrome).border(1).border_color(P.yellow).rounded(8)
  .child(div().flex_none().font_semibold().text_color(P.yellow).child(word)).child(div().flex_1().min_w(0).child(text)).children(buttons.filter(Boolean));
