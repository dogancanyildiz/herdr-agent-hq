// Where everything sits on the canvas. Pure: no Herdr, no gpui. World units are logical px at 100%.
//   store: { size: "s"|"m"|"l", frames: { [frameId]: {x,y,m?} }, cards: { [address]: {x,y,f,old?,w?,h?} }, view: {x,y,z} | null }  (shared "hq.canvas")
// `size` is every card's size; `w` and `h` are the one a person dragged that card to.
// A card's place is relative to its frame's saved origin, so dragging a frame carries its cards. `f` is that
// frame: in another project the place means nothing and the card is laid out afresh. `old` is its place in the
// frame it was in before: a card can change projects for a moment (its machine drops, its agent restarts).
// `m`: a person placed that frame; the others make room when one beside them grows.

// `text`: the terminal lines' font size. Neighbours stay under 1.58 apart in height: resize() then keeps frames apart.
export const SIZES = { s: { w: 320, h: 230, text: 11 }, m: { w: 380, h: 290, text: 12 }, l: { w: 500, h: 360, text: 14 } };
const V04 = { w: 310, h: 184 }; // the only size before `size` was kept
const MIN = { w: 240, h: 140 }, MAX = { w: 1200, h: 1000 };
export const HEAD = 34; // frame title row
const PAD = 14, GAP = 14, FRAME_GAP = 36, ASPECT = 2.4;
const MIN_Z = 0.15, MAX_Z = 2;

const isObj = (v) => Boolean(v) && typeof v === "object" && !Array.isArray(v);
const point = (p) => isObj(p) && Number.isFinite(p.x) && Number.isFinite(p.y);
const points = (o) => Object.fromEntries(Object.entries(isObj(o) ? o : {}).filter(([, p]) => point(p)).map(([k, p]) => [k, { x: p.x, y: p.y, ...(typeof p.f === "string" && { f: p.f }), ...(p.m === true && { m: true }), ...(p.w >= MIN.w && p.w <= MAX.w && p.h >= MIN.h && p.h <= MAX.h && { w: p.w, h: p.h }), ...(point(p.old) && typeof p.old.f === "string" && { old: { x: p.old.x, y: p.old.y, f: p.old.f } }) }]));

export function parseStore(raw) {
  const s = isObj(raw) ? raw : {}, v = s.view;
  return { size: Object.hasOwn(SIZES, s.size ?? "") ? s.size : "m", frames: points(s.frames), cards: points(s.cards), view: point(v) && v.z >= MIN_Z && v.z <= MAX_Z ? { x: v.x, y: v.y, z: v.z } : null };
}

const overlaps = (a, b, gap) => a.x < b.x + b.w + gap && b.x < a.x + a.w + gap && a.y < b.y + b.h + gap && b.y < a.y + a.h + gap;

// First free spot reading left to right, top to bottom: the origin, or just right of / below something placed.
function freeSpot(size, taken, gap, maxW, origin) {
  const xs = [origin.x, ...taken.map((b) => b.x + b.w + gap)].filter((x) => x >= origin.x && (x === origin.x || x + size.w <= origin.x + maxW));
  const ys = [origin.y, ...taken.map((b) => b.y + b.h + gap)].filter((y) => y >= origin.y);
  for (const y of ys.sort((a, b) => a - b)) for (const x of xs.sort((a, b) => a - b)) {
    if (!taken.some((b) => overlaps({ x, y, ...size }, b, gap))) return { x, y };
  }
  return origin; // not reached: below everything placed is always free
}

export function bounds(boxes) {
  if (!boxes.length) return { x: 0, y: 0, w: 0, h: 0 };
  const x = Math.min(...boxes.map((b) => b.x)), y = Math.min(...boxes.map((b) => b.y));
  return { x, y, w: Math.max(...boxes.map((b) => b.x + b.w)) - x, h: Math.max(...boxes.map((b) => b.y + b.h)) - y };
}

// One frame around its own origin: its cards (relative) and the box that wraps them.
function inner(frame, store) {
  const base = SIZES[store.size], sizeOf = (c) => { const p = store.cards[c.address]; return { w: p?.w ?? base.w, h: p?.h ?? base.h }; };
  const placed = [], cols = Math.max(1, Math.ceil(Math.sqrt(frame.cards.length)));
  const saved = (c) => { const p = store.cards[c.address], own = p && [p, p.old].find((q) => q && (q.f ?? frame.id) === frame.id); return own ? { x: own.x, y: own.y } : null; };
  for (const c of frame.cards.filter(saved)) placed.push({ address: c.address, ...saved(c), ...sizeOf(c) });
  for (const c of frame.cards.filter((c) => !saved(c)))
    placed.push({ address: c.address, ...freeSpot(sizeOf(c), placed, GAP, cols * (base.w + GAP), { x: PAD, y: HEAD + PAD }), ...sizeOf(c) });
  const slot = { x: PAD, y: HEAD + PAD, w: base.w, h: frame.cards.length ? 0 : base.h / 2 };
  const b = bounds(placed.length ? placed : [slot]);
  const x = Math.min(0, b.x - PAD), y = Math.min(0, b.y - PAD - HEAD);
  return { placed, box: { x, y, w: Math.max(b.x + b.w + PAD, (placed.length ? 0 : base.w) + 2 * PAD) - x, h: b.y + b.h + PAD - y } };
}

// `still`: leave overlapping frames where they are (a drag is under way).
export function layout(frames, store, still = false) {
  const items = frames.map((f) => ({ id: f.id, at: store.frames[f.id] ?? null, ...inner(f, store) }));
  const boxAt = (it, at) => ({ x: at.x + it.box.x, y: at.y + it.box.y, w: it.box.w, h: it.box.h });
  const taken = [];
  for (const it of [...items.filter((it) => it.at && store.frames[it.id].m), ...items.filter((it) => it.at && !store.frames[it.id].m)]) {
    const box = boxAt(it, it.at);
    if (!still && !store.frames[it.id].m && taken.some((b) => overlaps(box, b, 0))) it.at = null; else taken.push(box);
  }
  // Rows as long as a window-shaped block of all the frames is wide, so "fit" fills the screen.
  const rowW = Math.sqrt(ASPECT * items.reduce((sum, it) => sum + (it.box.w + FRAME_GAP) * (it.box.h + FRAME_GAP), 0));
  for (const it of items.filter((it) => !it.at)) {
    const spot = freeSpot({ w: it.box.w, h: it.box.h }, taken, FRAME_GAP, rowW, { x: 0, y: 0 });
    it.at = { x: spot.x - it.box.x, y: spot.y - it.box.y };
    taken.push(boxAt(it, it.at));
  }
  return {
    // ox/oy: the origin the store keeps (the box can start before it when a card was dragged out).
    frames: items.map((it) => ({ id: it.id, ox: it.at.x, oy: it.at.y, ...boxAt(it, it.at) })),
    cards: items.flatMap((it) => it.placed.map((c) => ({ address: c.address, frame: it.id, x: it.at.x + c.x, y: it.at.y + c.y, w: c.w, h: c.h }))),
  };
}

// The view maps world to screen: screen = world * z + (x, y). The world point under (px, py) stays there.
export function zoomAt(view, z, px, py) {
  if (!Number.isFinite(z)) return view;
  const next = Math.min(MAX_Z, Math.max(MIN_Z, z)), k = next / view.z;
  return { x: px - (px - view.x) * k, y: py - (py - view.y) * k, z: next };
}

export function fit(box, w, h, max = 1, pad = 40) {
  const z = Math.min(max, Math.max(MIN_Z, Math.min((w - 2 * pad) / Math.max(1, box.w), (h - 2 * pad) / Math.max(1, box.h))));
  return { x: w / 2 - (box.x + box.w / 2) * z, y: h / 2 - (box.y + box.h / 2) * z, z };
}

// "Tidy": forget every place and dragged size; layout() then lays all of it out afresh.
export const tidy = (store) => parseStore({ size: store?.size });

// Every place spread or drawn together with the cards' size, so an arrangement a person made stays the same one.
function scaled(store, from, size) {
  const to = SIZES[size], kx = to.w / from.w, ky = to.h / from.h;
  const inFrame = (p) => ({ ...p, x: PAD + (p.x - PAD) * kx, y: HEAD + PAD + (p.y - HEAD - PAD) * ky, ...(p.old && { old: inFrame(p.old) }) });
  const each = (o, fn) => Object.fromEntries(Object.entries(o).map(([k, p]) => [k, fn(p)]));
  return { ...store, size, frames: each(store.frames, (p) => ({ ...p, x: p.x * kx, y: p.y * ky })), cards: each(store.cards, inFrame) };
}
/** All cards in another size. The zoom stays, so bigger is bigger on screen; the middle of the view stays put. */
export function resizeAll(store, size, view, w, h) {
  const from = SIZES[store.size], next = scaled(store, from, size), kx = SIZES[size].w / from.w, ky = SIZES[size].h / from.h;
  return { ...next, view: { z: view.z, x: w / 2 - (w / 2 - view.x) * kx, y: h / 2 - (h / 2 - view.y) * ky } };
}
/** A store written before sizes were kept, once: its places at today's size, and a view that shows all. */
export const upgraded = (raw) => (isObj(raw) && !Object.hasOwn(SIZES, raw.size ?? "") ? { ...scaled(parseStore(raw), V04, "m"), view: null } : null);

/** One card dragged to w x h. The cards right of it and below it in its frame keep their distance. */
export function resizeCard(store, cards, address, w, h) {
  const me = cards.find((c) => c.address === address), next = { ...store.cards };
  const to = { w: Math.min(MAX.w, Math.max(MIN.w, w)), h: Math.min(MAX.h, Math.max(MIN.h, h)) }, dw = to.w - me.w, dh = to.h - me.h;
  const wide = Math.max(to.w, me.w), high = Math.max(to.h, me.h);
  for (const c of cards.filter((c) => c.frame === me.frame && c !== me)) {
    const p = next[c.address];
    if (c.x >= me.x + me.w && c.y < me.y + high && c.y + c.h > me.y) next[c.address] = { ...p, x: p.x + dw };
    else if (c.y >= me.y + me.h && c.x < me.x + wide && c.x + c.w > me.x) next[c.address] = { ...p, y: p.y + dh };
  }
  next[address] = { ...next[address], ...to };
  return { ...store, cards: next };
}

// Forget closed terminals and gone frames. An unreachable machine's terminals look closed but are not, and its
// spaces cannot be told from deleted ones, so while a machine is offline its cards and every frame are kept.
export function prune(store, liveCards, liveFrames, offline) {
  const keep = (o, test) => Object.fromEntries(Object.entries(o).filter(([k]) => test(k)));
  const machine = (address) => (address.includes("/") ? address.split("/")[0] : null);
  return { ...store, cards: keep(store.cards, (a) => liveCards.has(a) || offline.has(machine(a))), frames: keep(store.frames, (id) => liveFrames.has(id) || offline.size > 0) };
}

export const detail = (z) => (z < 0.42 ? "far" : z < 0.85 ? "mid" : "near");

// The store with every shown place written down, so new arrivals and a changed order move nothing. The same
// object back when nothing is new.
export function pinned(store, out) {
  const same = (f) => { const p = store.frames[f.id]; return p && p.x === f.ox && p.y === f.oy; };
  if (out.frames.every(same) && out.cards.every((c) => store.cards[c.address]?.f === c.frame)) return store;
  const at = new Map(out.frames.map((f) => [f.id, { ...store.frames[f.id], x: f.ox, y: f.oy }]));
  const before = (c) => { const p = store.cards[c.address]; return !p || p.f === c.frame ? p?.old : p.f ? { x: p.x, y: p.y, f: p.f } : null; };
  return {
    ...store,
    frames: { ...store.frames, ...Object.fromEntries(at) },
    cards: { ...store.cards, ...Object.fromEntries(out.cards.map((c) => [c.address, { x: c.x - at.get(c.frame).x, y: c.y - at.get(c.frame).y, f: c.frame, ...(store.cards[c.address]?.w && { w: c.w, h: c.h }), ...(before(c) && { old: before(c) }) }])) },
  };
}
