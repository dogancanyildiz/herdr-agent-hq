// Pixel-art floor decor, drawn from rectangles like the desks in floor.js. Each kind fills exactly the box
// ITEM_SIZE (floorthemes.js) gives it. Decor never takes clicks (no ids) and animates only natively.
import { div } from "gpui-kit";
import { P } from "./kit.js";

const WOOD = "#b08968", WOOD_TOP = "#d4a57c", WOOD_DARK = "#7f5f48", METAL = "#5a6673", INK = "#0b0e14", PAPER = "#d9d7ce";
const r = (x, y, w, h, c) => div().absolute().left(x).top(y).w(w).h(h).bg(c);
const box = (w, h, ...kids) => div().relative().w(w).h(h).children(kids);

const ITEMS = {
  coffee: () => box(34, 62,
    r(9, 0, 4, 8, "#d9d7ce55").loop("top", { from: 6, to: 0, period: 1800, easing: "ease-out" }),
    r(19, 3, 4, 8, "#d9d7ce44").loop("top", { from: 8, to: 2, period: 2300, easing: "ease-out" }),
    r(0, 16, 34, 46, METAL), r(0, 16, 34, 10, "#1b1f29"), r(0, 50, 34, 12, WOOD_DARK), r(14, 32, 6, 6, P.red)),
  couch: () => box(96, 38, r(0, 10, 96, 28, "#7f6bb0"), r(0, 0, 96, 14, "#9a86cc"), r(0, 0, 8, 38, "#6a5797"), r(88, 0, 8, 38, "#6a5797")),
  mugtable: () => box(60, 34, r(0, 12, 60, 8, WOOD), r(0, 12, 60, 3, WOOD_TOP), r(6, 20, 5, 14, WOOD_DARK), r(49, 20, 5, 14, WOOD_DARK),
    r(10, 4, 8, 8, PAPER), r(30, 4, 8, 8, P.peach), r(44, 5, 7, 7, P.blue)),
  whiteboard: () => box(92, 64, r(0, 0, 92, 54, PAPER), r(0, 0, 92, 4, METAL), r(8, 10, 14, 12, P.yellow), r(28, 10, 14, 12, P.pink),
    r(8, 28, 14, 12, P.green), r(52, 12, 30, 2, "#10141c"), r(52, 20, 22, 2, "#10141c"), r(44, 54, 4, 10, METAL)),
  plant: () => box(26, 44, r(0, 0, 26, 26, P.green), r(4, 4, 6, 6, "#7fb03a"), r(5, 26, 16, 18, WOOD)),
  monitorwall: () => box(120, 64, ...[0, 41, 82].map((x, i) => r(x, 4, 38, 30, INK)), r(4, 26, 30, 2, P.green), r(4, 18, 10, 8, P.green),
    r(45, 14, 30, 2, P.blue).loop("width", { from: 8, to: 30, period: 2600, easing: "ease-in-out" }), r(86, 10, 6, 20, P.yellow), r(94, 18, 6, 12, P.green),
    r(0, 40, 120, 6, METAL), r(56, 46, 8, 18, METAL)),
  nocsign: () => box(56, 22, div().absolute().left(0).top(0).w(56).h(22).bg(P.peach).text_color(INK).text_size(11).font_semibold()
    .flex().items_center().justify_center().child("NOC")),
  cabletray: () => box(120, 12, r(0, 2, 120, 8, "#1b1f29"), r(0, 4, 120, 2, P.blue), r(0, 7, 120, 2, P.yellow), r(0, 2, 120, 1, METAL)),
  vault: () => box(64, 72, r(0, 0, 64, 72, METAL), r(6, 6, 52, 60, "#8a9199"), r(22, 22, 20, 20, METAL), r(30, 16, 4, 32, "#2d3640"), r(16, 30, 32, 4, "#2d3640")),
  shield: () => box(34, 40, r(2, 0, 30, 26, P.red), r(8, 26, 18, 8, P.red), r(13, 34, 8, 6, P.red), r(12, 8, 10, 10, PAPER), r(15, 4, 4, 6, PAPER)),
  cctv: () => box(30, 80, r(13, 16, 4, 64, METAL), r(0, 2, 26, 12, PAPER), r(22, 4, 8, 8, INK),
    r(4, 6, 4, 4, P.red).loop("opacity", { from: 0.2, to: 1, period: 1200, easing: "linear" })),
  codewall: () => box(96, 64, r(0, 0, 96, 54, INK), r(0, 54, 96, 10, METAL),
    div().absolute().left(6).top(6).w(84).h(44).overflow_hidden().text_size(9).text_color(P.green)
      .frames(["10 01 ssh ok", "01 10 scan..", "1 0 11 auth", "0 11 0 deny", "11 0 1 ok"], 400)),
  stripe: () => box(140, 12, r(0, 0, 140, 12, P.yellow), ...[0, 28, 56, 84, 112].map((x) => r(x + 6, 0, 12, 12, INK))),
  easel: () => box(44, 70, r(6, 20, 4, 50, WOOD_DARK), r(34, 20, 4, 50, WOOD_DARK), r(0, 0, 44, 36, PAPER), r(8, 8, 12, 10, P.mauve), r(22, 16, 14, 12, P.blue)),
  palette: () => box(34, 24, r(0, 4, 34, 18, WOOD_TOP), r(4, 8, 6, 6, P.red), r(13, 8, 6, 6, P.blue), r(22, 8, 6, 6, P.green), r(10, 16, 6, 4, P.yellow)),
  moodboard: () => box(80, 58, r(0, 0, 80, 50, "#7f5f48"), r(6, 6, 20, 16, P.pink), r(30, 6, 18, 22, P.teal), r(52, 8, 22, 14, P.mauve), r(8, 28, 24, 16, P.yellow), r(36, 50, 4, 8, WOOD_DARK)),
  bell: () => box(30, 34, r(13, 0, 4, 6, P.yellow), r(5, 6, 20, 18, P.yellow), r(0, 24, 30, 6, P.yellow), r(12, 30, 6, 4, WOOD_DARK)),
  target: () => box(52, 52, r(0, 0, 52, 52, P.red), r(8, 8, 36, 36, PAPER), r(16, 16, 20, 20, P.red), r(23, 23, 6, 6, PAPER)),
  headset: () => box(50, 40, r(0, 24, 50, 6, WOOD), r(4, 30, 4, 10, WOOD_DARK), r(42, 30, 4, 10, WOOD_DARK), r(14, 4, 22, 4, METAL), r(12, 8, 6, 12, INK), r(32, 8, 6, 12, INK)),
  tickets: () => box(80, 58, r(0, 0, 80, 50, PAPER), ...[6, 22, 38].map((y, i) => r(6, y, i === 1 ? 50 : 66, 8, [P.red, P.yellow, P.green][i])), r(38, 50, 4, 8, METAL)),
  bookshelf: () => box(60, 74, r(0, 0, 60, 74, WOOD_DARK), ...[4, 28, 52].map((y, i) => r(4, y + 4, 52, 16, [P.blue, P.peach, P.teal][i])), r(20, 32, 4, 16, P.mauve)),
  plantwall: () => box(70, 70, r(0, 0, 70, 70, "#2d3640"), ...[[4, 4], [26, 8], [48, 4], [10, 30], [36, 32], [6, 52], [44, 52]].map(([x, y]) => r(x, y, 18, 14, P.green))),
  chartwall: () => box(96, 64, r(0, 0, 96, 54, INK), ...[[8, 30], [24, 18], [40, 24], [56, 10], [72, 4]].map(([x, h]) => r(x, 48 - h - 10, 12, h + 10, P.blue)), r(46, 54, 4, 10, METAL)),
  printer: () => box(46, 38, r(0, 12, 46, 26, METAL), r(8, 0, 30, 14, PAPER), r(6, 18, 34, 4, INK), r(36, 26, 5, 5, P.green)),
  cooler: () => box(22, 54, r(0, 0, 22, 54, PAPER), r(0, 0, 22, 22, "#74c7ec"), r(0, 22, 22, 4, "#89dceb")),
  coffeetable: () => box(60, 26, r(0, 6, 60, 8, WOOD), r(0, 6, 60, 3, WOOD_TOP), r(6, 14, 5, 12, WOOD_DARK), r(49, 14, 5, 12, WOOD_DARK), r(24, 0, 10, 6, PAPER)),
};

/** One decor item at its layout box (absolute inside the floor area). */
export function decorItem(d) {
  const draw = ITEMS[d.kind];
  return draw ? div().absolute().left(d.x).top(d.y).w(d.width).h(d.height).child(draw()) : null;
}


/**
 * The meeting strip (thin, full width): a long whiteboard on the wall with the "leads meet here" note,
 * kanban stickies and scribbles; under it a long table with chairs on both sides; a small plant at each end.
 * Fills `width` × `height` px (about 74 px tall); no ids.
 */
export function meetingRoom(width, height, heading, sub) {
  const boardH = Math.round(height * 0.45), boardX = 26, boardW = width - 52;
  const tableX = 70, tableW = Math.max(120, width - 140), tableY = boardH + Math.round((height - boardH) / 2) - 3;
  const n = Math.max(2, Math.min(14, Math.floor(tableW / 70))), step = tableW / n;
  const chairs = [];
  for (let i = 0; i < n; i++) {
    const x = Math.round(tableX + step * i + step / 2 - 8);
    chairs.push(r(x, tableY - 7, 16, 5, METAL), r(x, tableY + 8, 16, 5, METAL));
  }
  const stickies = [P.yellow, P.pink, P.green, P.blue, P.mauve].map((c, i) => r(boardX + boardW - 24 - i * 20, 6 + (i % 2) * 10, 14, 12, c));
  const plant = (x) => [r(x, height - 26, 16, 14, P.green), r(x + 3, height - 12, 10, 12, WOOD)];
  return box(width, height,
    r(boardX, 0, boardW, boardH, PAPER), r(boardX, 0, boardW, 3, METAL),
    ...stickies,
    r(boardX + boardW / 2, boardH / 2 - 4, Math.min(160, boardW / 5), 2, "#10141c"), r(boardX + boardW / 2, boardH / 2 + 4, Math.min(100, boardW / 7), 2, P.blue),
    h_row(boardX + 10, Math.max(2, boardH / 2 - 8), Math.max(40, boardW - 130), heading, sub),
    ...chairs,
    r(tableX, tableY, tableW, 8, WOOD), r(tableX, tableY, tableW, 3, WOOD_TOP),
    ...plant(0), ...plant(width - 16));
}

// "Leads meet here · handoff, decisions, review" on one line of the whiteboard.
const h_row = (x, y, w, heading, sub) => div().absolute().left(x).top(y).w(w).overflow_hidden().whitespace_nowrap().flex().gap(8).text_size(10).text_color("#10141c")
  .child(div().font_semibold().child(heading)).child(div().text_color("#3a4250").child(sub));
