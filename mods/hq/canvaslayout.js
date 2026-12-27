// Where everything sits on the canvas. Pure: no Herdr, no gpui. World units are logical px at 100%.
//   store: { frames: { [frameId]: {x,y,m?} }, cards: { [address]: {x,y,f,old?} }, view: {x,y,z} | null }  (shared "hq.canvas")
// A card's place is relative to its frame's saved origin, so dragging a frame carries its cards. `f` is that
// frame: in another project the place means nothing and the card is laid out afresh. `old` is its place in the
// frame it was in before: a card can change projects for a moment (its machine drops, its agent restarts).
// `m`: a person placed that frame; the others make room when one beside them grows.

export const CARD = { w: 310, h: 184 };
export const HEAD = 34; // frame title row
const PAD = 14, GAP = 14, FRAME_GAP = 36, ASPECT = 2.4;
const MIN_Z = 0.15, MAX_Z = 2;

const isObj = (v) => Boolean(v) && typeof v === "object" && !Array.isArray(v);
const point = (p) => isObj(p) && Number.isFinite(p.x) && Number.isFinite(p.y);
const points = (o) => Object.fromEntries(Object.entries(isObj(o) ? o : {}).filter(([, p]) => point(p)).map(([k, p]) => [k, { x: p.x, y: p.y, ...(typeof p.f === "string" && { f: p.f }), ...(p.m === true && { m: true }), ...(point(p.old) && typeof p.old.f === "string" && { old: { x: p.old.x, y: p.old.y, f: p.old.f } }) }]));

export function parseStore(raw) {
  const s = isObj(raw) ? raw : {}, v = s.view;
  return { frames: points(s.frames), cards: points(s.cards), view: point(v) && v.z >= MIN_Z && v.z <= MAX_Z ? { x: v.x, y: v.y, z: v.z } : null };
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
  const placed = [], cols = Math.max(1, Math.ceil(Math.sqrt(frame.cards.length)));
  const saved = (c) => { const p = store.cards[c.address], own = p && [p, p.old].find((q) => q && (q.f ?? frame.id) === frame.id); return own ? { x: own.x, y: own.y } : null; };
  for (const c of frame.cards.filter(saved)) placed.push({ address: c.address, ...saved(c), ...CARD });
  for (const c of frame.cards.filter((c) => !saved(c)))
    placed.push({ address: c.address, ...freeSpot(CARD, placed, GAP, cols * (CARD.w + GAP), { x: PAD, y: HEAD + PAD }), ...CARD });
  const slot = { x: PAD, y: HEAD + PAD, w: CARD.w, h: frame.cards.length ? 0 : CARD.h / 2 };
  const b = bounds(placed.length ? placed : [slot]);
  const x = Math.min(0, b.x - PAD), y = Math.min(0, b.y - PAD - HEAD);
  return { placed, box: { x, y, w: Math.max(b.x + b.w + PAD, CARD.w + 2 * PAD) - x, h: b.y + b.h + PAD - y } };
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
    cards: items.flatMap((it) => it.placed.map((c) => ({ address: c.address, frame: it.id, x: it.at.x + c.x, y: it.at.y + c.y }))),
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

// "Tidy": forget every place; layout() then lays all of it out afresh.
export const tidy = () => parseStore(null);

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
    cards: { ...store.cards, ...Object.fromEntries(out.cards.map((c) => [c.address, { x: c.x - at.get(c.frame).x, y: c.y - at.get(c.frame).y, f: c.frame, ...(before(c) && { old: before(c) }) }])) },
  };
}
