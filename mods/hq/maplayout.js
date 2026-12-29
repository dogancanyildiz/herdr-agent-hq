// Where the map's cards stand: a grid that fits the window. Pure. A saved place is the middle of a cell as a share
// of the map (0..1), so it means the same corner in a small and a large window. A card can cover more cells.
//   store: { size: "s" | "m" | "l", places: { [key]: { x, y, w?, h? } } }   x, y: its top left cell; w, h: cells, 1 when absent
export const SIZES = { s: 0.86, m: 1, l: 1.28 };
export const CARD = { w: 206, h: 106, low: 46, pills: 26 }; // at size m; `low`: the short card of a crowded map
export const MAX_SPAN = 3;
const GAP = { x: 84, y: 22 }; // room for a line and its number
const spanOf = (p) => ({ w: p?.w ?? 1, h: p?.h ?? 1 });

export function parsePlaces(raw) {
  const places = {};
  for (const [key, p] of Object.entries(raw?.places ?? {})) {
    if (![p?.x, p?.y].every((v) => Number.isFinite(v) && v >= 0 && v <= 1)) continue;
    places[key] = { x: p.x, y: p.y };
    for (const side of ["w", "h"]) if (Number.isInteger(p[side]) && p[side] > 1 && p[side] <= MAX_SPAN) places[key][side] = p[side];
  }
  return { size: Object.hasOwn(SIZES, String(raw?.size)) ? raw.size : "m", places };
}

/** Columns and rows for these cards at the store's size; more rows than fit make the cards short. */
export function gridFor(keys, store, w, h) {
  const k = SIZES[store.size], cols = Math.max(1, Math.floor((w + GAP.x) / (CARD.w * k + GAP.x))), full = (CARD.h + CARD.pills) * k + GAP.y;
  const n = keys.reduce((sum, key) => { const s = spanOf(store.places[key]); return sum + Math.min(s.w, cols) * s.h; }, 0);
  const rows = Math.max(1, Math.ceil(n / cols), Math.floor(h / full));
  return { cols, rows, k, low: rows * full > h + GAP.y };
}

const share = (cell, g) => ({ x: (cell.c + 0.5) / g.cols, y: (cell.r + 0.5) / g.rows });
const cellsOf = (g) => Array.from({ length: g.cols * g.rows }, (_, i) => ({ c: i % g.cols, r: Math.floor(i / g.cols) }));
const id = (cell) => `${cell.c},${cell.r}`;
const covers = (cell, w = cell.w ?? 1, h = cell.h ?? 1) => Array.from({ length: w * h }, (_, i) => ({ c: cell.c + (i % w), r: cell.r + Math.floor(i / w) }));
const far = (a, b) => Math.hypot(a.c - b.c, a.r - b.r);
const mid = (cell) => ({ c: cell.c + ((cell.w ?? 1) - 1) / 2, r: cell.r + ((cell.h ?? 1) - 1) / 2 });
// How far a cell is from the straight line between two others; Infinity when it is not between them.
function offLine(p, a, b) {
  const dx = b.c - a.c, dy = b.r - a.r, len = dx * dx + dy * dy, t = len ? ((p.c - a.c) * dx + (p.r - a.r) * dy) / len : 0;
  return t <= 0 || t >= 1 ? Infinity : Math.hypot(p.c - a.c - t * dx, p.r - a.r - t * dy);
}

/**
 * Every node on its own cells: Map key -> { c, r, w, h }. Large ones go first, then the saved ones, to the free cell nearest their place, so a
 * newcomer never moves them. A new one goes beside those it talks to, the busiest talker to the middle, and one
 * that talks to nobody to the nearest free edge, off the lines already drawn.
 * `links`: [{ a, b }] by key.
 */
export function placeCards(keys, links, store, g) {
  const cells = cellsOf(g), free = new Map(cells.map((c) => [id(c), c])), at = new Map();
  const take = (key, score, w = 1, h = 1) => {
    let best = null, low = Infinity;
    for (const cell of free.values()) {
      if ((w > 1 || h > 1) && !covers(cell, w, h).every((c) => free.has(id(c)))) continue;
      const s = score(cell); if (s < low - 1e-9) { low = s; best = cell; }
    }
    if (!best) return void (w * h > 1 && take(key, score)); // no room for its size now: one cell, the wish stays saved
    for (const c of covers(best, w, h)) free.delete(id(c));
    at.set(key, { ...best, w, h });
  };
  const list = keys, saved = list.filter((k) => store.places[k]), shown = new Set(list);
  // Places of those resting now: a new card stays off them while there is room, so they find them free again.
  const held = new Set(Object.entries(store.places).filter(([k]) => !shown.has(k)).flatMap(([, p]) => covers(cellAt(p.x, p.y, 1, 1, g), p.w, p.h)).map(id));
  // The one closest to its own cell first: two that want the same cell are settled the same way every time.
  const want = (k) => ({ c: store.places[k].x * g.cols - 0.5, r: store.places[k].y * g.rows - 0.5 });
  const miss = (k) => Math.min(...cells.map((c) => far(c, want(k))));
  const span = (k) => { const s = spanOf(store.places[k]); return { w: Math.min(s.w, g.cols), h: Math.min(s.h, g.rows) }; }, area = (k) => span(k).w * span(k).h;
  for (const k of [...saved].sort((a, b) => area(b) - area(a) || miss(a) - miss(b) || (a < b ? -1 : 1))) take(k, (cell) => far(cell, want(k)), span(k).w, span(k).h);

  const partners = (k) => links.flatMap((l) => (l.a === k ? [l.b] : l.b === k ? [l.a] : []));
  const middle = { c: (g.cols - 1) / 2, r: (g.rows - 1) / 2 };
  const drawn = () => links.filter((l) => at.has(l.a) && at.has(l.b)).map((l) => [mid(at.get(l.a)), mid(at.get(l.b))]);
  const left = new Set(list.filter((k) => !at.has(k)));
  while (left.size) {
    // Next: most partners already placed, then most partners at all.
    const rank = (k) => { const p = partners(k); return [p.filter((x) => at.has(x)).length, p.length]; };
    const next = [...left].sort((a, b) => { const x = rank(a), y = rank(b); return y[0] - x[0] || y[1] - x[1] || list.indexOf(a) - list.indexOf(b); })[0];
    left.delete(next);
    const near = partners(next).filter((k) => at.has(k)).map((k) => mid(at.get(k))), lines = drawn();
    take(next, (cell) => {
      const under = lines.filter(([a, b]) => offLine(cell, a, b) < 0.4).length; // a line would run behind this card
      const blocked = near.reduce((n, p) => n + [...at.values()].filter((o) => offLine(mid(o), p, cell) < 0.4).length, 0);
      const pull = near.length ? near.reduce((n, p) => n + far(cell, p), 0) / near.length : partners(next).length ? far(cell, middle) : g.cols + g.rows - far(cell, middle);
      return pull + 3 * (under + blocked) + (held.has(id(cell)) ? 1000 : 0);
    });
  }
  return at;
}

/** The store with every placed card written down; the same object when nothing is new. */
export function pinPlaces(store, at, g) {
  const fresh = [...at].filter(([k]) => !store.places[k]);
  return fresh.length ? { ...store, places: { ...store.places, ...Object.fromEntries(fresh.map(([k, cell]) => [k, share(cell, g)])) } } : store;
}

/** A card dropped on a cell; whoever stood there takes the place it left. */
export function dropCard(store, at, g, key, cell) {
  const from = at.get(key), other = [...at].find(([k, c]) => k !== key && covers(c).some((x) => id(x) === id(cell)))?.[0];
  const put = (k, to) => ({ ...store.places[k], ...share({ c: Math.min(to.c, g.cols - (at.get(k).w ?? 1)), r: Math.min(to.r, g.rows - (at.get(k).h ?? 1)) }, g) });
  return { ...store, places: { ...store.places, [key]: put(key, cell), ...(other ? { [other]: put(other, from) } : {}) } };
}

/** A card over w x h cells (1 to MAX_SPAN, inside the grid). */
export function spanCard(store, at, g, key, w, h) {
  const cell = at.get(key), fit = (v, room) => Math.max(1, Math.min(MAX_SPAN, room, Math.round(v))), s = { w: fit(w, g.cols - cell.c), h: fit(h, g.rows - cell.r) };
  const { x, y } = store.places[key] ?? share(cell, g);
  return { ...store, places: { ...store.places, [key]: { x, y, ...(s.w > 1 ? { w: s.w } : {}), ...(s.h > 1 ? { h: s.h } : {}) } } };
}

/** The cell under a point of the map. */
export const cellAt = (x, y, w, h, g) => ({ c: Math.max(0, Math.min(g.cols - 1, Math.floor((x / w) * g.cols))), r: Math.max(0, Math.min(g.rows - 1, Math.floor((y / h) * g.rows))) });

/** Pixels of a cell's card. */
export function boxOf(cell, w, h, g) {
  const cw = w / g.cols, ch = h / g.rows, height = g.low ? Math.min(CARD.low * g.k, ch - 6) : CARD.h * g.k, width = Math.min(CARD.w * g.k, cw - 10);
  return { x: (cell.c + 0.5) * cw - width / 2, y: (cell.r + 0.5) * ch - (height + (g.low ? 0 : CARD.pills * g.k)) / 2, w: width + ((cell.w ?? 1) - 1) * cw, h: height + ((cell.h ?? 1) - 1) * ch };
}

/** A new tab in a project takes over the place of that project's closed one; an agent split off in a tab, or left alone
 *  in it again, that tab's own. `nodes`: every agent, resting ones too. `open`: keys of the tabs still there, whose
 *  agent may come back. */
export function inheritPlaces(store, nodes, open = []) {
  const live = new Set(nodes.map((n) => n.key)), places = { ...store.places };
  let changed = false;
  for (const n of nodes) {
    if (places[n.key]) continue;
    const free = Object.keys(places).filter((k) => !live.has(k) && k.startsWith(`${n.spaceId}/`));
    const old = free.find((k) => n.key.startsWith(`${k}/`) || k.startsWith(`${n.key}/`)) ?? free.find((k) => !open.some((x) => k === x || k.startsWith(`${x}/`)));
    if (old) { places[n.key] = places[old]; delete places[old]; changed = true; }
  }
  return changed ? { ...store, places } : store;
}

/** Places of cards whose space is gone are dropped; `alive(key)` decides. */
export function prunePlaces(store, alive) {
  const kept = Object.entries(store.places).filter(([k]) => alive(k));
  return kept.length === Object.keys(store.places).length ? store : { ...store, places: Object.fromEntries(kept) };
}

/** The part of a line between two cards that is outside both: [[x, y], [x, y]], or null when they touch. */
export function between(a, b, pad = 6) {
  const m = (r) => [r.x + r.w / 2, r.y + r.h / 2], [ax, ay] = m(a), [bx, by] = m(b), dx = bx - ax, dy = by - ay;
  const out = (r) => Math.min((r.w / 2 + pad) / Math.abs(dx || 1e-6), (r.h / 2 + pad) / Math.abs(dy || 1e-6)), s = out(a), e = out(b);
  return s + e >= 1 ? null : [[ax + dx * s, ay + dy * s], [bx - dx * e, by - dy * e]];
}
