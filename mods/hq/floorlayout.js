// Pure, deterministic floor geometry (no herdr import; node --test). Rectangles are logical pixels inside the
// floor area. Department COLUMNS: the first department in `order` is the middle and widest column (about 2× a
// wing); the 2nd goes left, the 3rd right, then left, right… Each column holds its department's room card
// (desks, then its themed decor) and that department's project cards below. A thin meeting strip runs across
// the top, a thin lounge strip across the bottom. Columns that do not fit wrap to another row, centre first.
import { ITEM_SIZE, LOUNGE, themeOf } from "./floorthemes.js";

export const MARGIN = 20, GAP_X = 18, GAP_Y = 26; // GAP_Y leaves room for a card's title tab (14 px above it)
export const CARD_PAD = 16, CARD_TOP = 26; // 4 px border + 12 px padding; the title tab sits in the top 26 px
const ITEM_W = 116, ROW_H = 138, DECOR_GAP = 10;
export const WING_MIN = 220, PROJECT_MIN = 250, MEETING_H = 90; // a wing still fits one desk row and its card

/** Decor items flowed into rows no wider than `maxW`, bottom-aligned per row; positions relative to the set. */
export function decorSet(items, maxW = 300) {
  const rows = [];
  let row = { items: [], width: 0, height: 0 };
  for (const kind of items) {
    const [w, h] = ITEM_SIZE[kind] ?? [30, 30];
    if (row.items.length && row.width + DECOR_GAP + w > maxW) { rows.push(row); row = { items: [], width: 0, height: 0 }; }
    row.items.push({ kind, x: row.width ? row.width + DECOR_GAP : 0, w, h });
    row.width = row.width ? row.width + DECOR_GAP + w : w;
    row.height = Math.max(row.height, h);
  }
  if (row.items.length) rows.push(row);
  const out = [];
  let y = 0;
  for (const r of rows) {
    for (const it of r.items) out.push({ kind: it.kind, x: it.x, y: y + r.height - it.h, width: it.w, height: it.h });
    y += r.height + DECOR_GAP;
  }
  return { items: out, width: Math.max(0, ...rows.map((r) => r.width)), height: Math.max(0, y - DECOR_GAP) };
}

const items = (zone) => (zone.seats?.length ?? 0) + (zone.racks?.length ?? 0);

/** A card of `width`: its desks (and racks) in rows, then (room cards) its decor; height and desks per row. */
export function cardSize(zone, width, decor = null) {
  const inner = width - 2 * CARD_PAD, fits = Math.max(1, Math.floor((inner + 12) / ITEM_W));
  // Project desks sit 4 in a row when the card is wide enough, else 2 + 2 (never 3 + 1).
  const perRow = zone.kind === "project" ? (fits >= 4 ? 4 : fits >= 2 ? 2 : 1) : fits;
  const rows = Math.ceil(items(zone) / perRow);
  const desks = rows ? rows * ROW_H - 14 : 24; // an empty card still shows its "empty" line
  return { height: CARD_TOP + desks + (decor?.items.length ? DECOR_GAP + decor.height : 0) + CARD_PAD, perRow };
}

const cache = { key: null, value: null };

/**
 * @param {{ zones: any[] }} model zones from org() (plus the floor's own meeting room)
 * @param {string[]} order department ids, sidebar order
 * @param {number} width floor width in logical pixels (window px / settings().zoom)
 */
export function layoutFloor(model, order, width) {
  const W = Math.max(320, Math.floor(width || 980)), avail = W - 2 * MARGIN;
  const zones = model.zones ?? [];
  // Rendering re-runs often; geometry only depends on ids, kinds, sizes, order and width.
  const key = JSON.stringify([W, order, zones.map((z) => [z.id, z.kind, z.dept, z.name, z.space, items(z)])]);
  if (cache.key === key) return cache.value;

  const depts = order.map((id) => zones.find((z) => z.kind === "dept" && z.dept === id)).filter(Boolean);
  const known = new Set(depts.map((z) => z.dept));
  const projectsOf = new Map(depts.map((d) => [d.dept, []]));
  for (const z of zones) {
    if (z.kind !== "project") continue;
    const home = known.has(z.dept) ? z.dept : depts[0]?.dept; // unknown department: the centre column
    if (home) projectsOf.get(home).push(z);
  }

  const out = [], decorations = [], columns = [];
  let y = MARGIN;
  const meeting = zones.find((z) => z.id === "meeting"), lounge = zones.find((z) => z.id === "shared");
  if (meeting) { out.push({ id: meeting.id, kind: "shared", dept: "shared", x: MARGIN, y, width: avail, height: MEETING_H, perRow: 1 }); y += MEETING_H + GAP_Y; }

  // Rows of columns. The first row holds the centre (2 units) and as many wings (1 unit) as fit at WING_MIN;
  // later rows hold wings only, at equal widths, never wider than the row above's wings (a lone department in
  // the last row keeps the wing width, centred). One department per row when even that does not fit.
  let rest = depts.slice(), first = true, wing = Infinity;
  while (rest.length) {
    const units = (k) => (first && k > 1 ? k + 1 : k);
    let k = rest.length;
    while (k > 1 && (avail - (k - 1) * GAP_X) / units(k) < WING_MIN) k--;
    const row = rest.slice(0, k), unit = first ? (avail - (k - 1) * GAP_X) / units(k) : Math.min(wing, (avail - (k - 1) * GAP_X) / k);
    if (!first || k > 1) wing = unit;
    // Display order, left to right: …, 4th, 2nd, centre, 3rd, 5th, … (in later rows: same, without a centre).
    const shown = first
      ? [...row.filter((_, i) => i % 2 === 1).reverse(), row[0], ...row.filter((_, i) => i > 0 && i % 2 === 0)]
      : [...row.filter((_, i) => i % 2 === 0).reverse(), ...row.filter((_, i) => i % 2 === 1)];
    const rowW = first ? avail : k * Math.floor(unit) + (k - 1) * GAP_X;
    let x = MARGIN + Math.max(0, Math.floor((avail - rowW) / 2)), bottom = y;
    for (const d of shown) {
      const w = Math.floor(first && d === row[0] && k > 1 ? 2 * unit : unit);
      const set = decorSet(themeOf({ id: d.dept, name: d.name }).items, w - 2 * CARD_PAD);
      const room = cardSize(d, w, set);
      out.push({ id: d.id, kind: "dept", dept: d.dept, x, y, width: w, height: room.height, perRow: room.perRow });
      const decorY = y + room.height - CARD_PAD - set.height;
      for (const it of set.items) decorations.push({ kind: it.kind, dept: d.dept, x: x + CARD_PAD + it.x, y: decorY + it.y, width: it.width, height: it.height });
      // Project cards: up to three per row where each card still gets PROJECT_MIN, else two, else one;
      // a row shares its tallest card.
      const per = w >= 3 * PROJECT_MIN + 2 * GAP_X ? 3 : w >= 2 * PROJECT_MIN + GAP_X ? 2 : 1, pw = Math.floor((w - (per - 1) * GAP_X) / per);
      let cy = y + room.height + GAP_Y;
      const list = projectsOf.get(d.dept);
      for (let i = 0; i < list.length; i += per) {
        const cards = list.slice(i, i + per).map((z, j) => ({ z, x: x + j * (pw + GAP_X), s: cardSize(z, pw) }));
        const h = Math.max(...cards.map((c) => c.s.height));
        for (const c of cards) out.push({ id: c.z.id, kind: "project", dept: d.dept, space: c.z.space ?? null, x: c.x, y: cy, width: pw, height: h, perRow: c.s.perRow });
        cy += h + GAP_Y;
      }
      columns.push({ id: d.id, dept: d.dept, x, y, width: w, height: cy - GAP_Y - y });
      bottom = Math.max(bottom, cy - GAP_Y);
      x += w + GAP_X;
    }
    y = bottom + GAP_Y;
    rest = rest.slice(k);
    first = false;
  }

  if (lounge) {
    // Thin strip: the standing figures on the left, the break furniture at the right end.
    const set = decorSet(LOUNGE.items, 1000), seatsW = Math.max(ITEM_W, avail - set.width - GAP_X - 2 * CARD_PAD);
    const perRow = Math.max(1, Math.floor((seatsW + 12) / ITEM_W)), rows = Math.max(1, Math.ceil((lounge.seats?.length ?? 0) / perRow));
    const h = CARD_TOP + Math.max(rows * 112 - 8, set.height) + CARD_PAD;
    out.push({ id: lounge.id, kind: "shared", dept: "shared", x: MARGIN, y, width: avail, height: h, perRow });
    for (const it of set.items) decorations.push({ kind: it.kind, dept: "shared", x: W - MARGIN - CARD_PAD - set.width + it.x, y: y + h - CARD_PAD - set.height + it.y, width: it.width, height: it.height });
    y += h + GAP_Y;
  }

  const value = { width: W, height: y - GAP_Y + MARGIN, zones: out, decorations, columns };
  cache.key = key; cache.value = value;
  return value;
}

const inside = (r, x, y) => x >= r.x && x <= r.x + r.width && y >= r.y && y <= r.y + r.height;

/** The department a point drops onto: the room card id of the column (room card or project cards) under it. */
export function zoneAt(layout, x, y) {
  return layout.columns.find((c) => inside(c, x, y))?.id ?? null;
}

/**
 * What a project dropped at floor point (x, y) does: `{ kind: "move", dept }` onto another department's column,
 * `{ kind: "reorder", dept, to, place, rect }` onto another card of its own department (before or after it by
 * the half of that card the pointer is in: left/right when cards share a row, else top/bottom), or null
 * (demo, no target, elsewhere in its own column). `target` is zoneAt(layout, x, y).
 */
export function dropDecision({ project, target, layout, demo, x = NaN, y = NaN }) {
  if (demo || !project || project.kind !== "project" || !project.space || !target) return null;
  const dept = layout.zones.find((r) => r.id === target)?.dept;
  if (!dept) return null;
  if (dept !== project.dept) return { kind: "move", dept };
  const rect = layout.zones.find((r) => r.kind === "project" && r.dept === dept && r.space && inside(r, x, y));
  if (!rect || rect.space === project.space) return null;
  const col = layout.columns.find((c) => c.dept === dept);
  const sideways = col && rect.width < col.width;
  const after = sideways ? x > rect.x + rect.width / 2 : y > rect.y + rect.height / 2;
  return { kind: "reorder", dept, to: rect.space, place: after ? "after" : "before", rect, sideways };
}
