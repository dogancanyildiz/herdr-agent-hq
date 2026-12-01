// Pure, deterministic floor geometry (no herdr import; node --test). Rectangles are logical pixels inside the
// floor area. One open floor, no boxes: the first department in `order` sits top centre, the others alternate
// left / right wings; each department's decor corner and project desk clusters are packed around it.
import { ITEM_SIZE, LOUNGE, themeOf } from "./floorthemes.js";

export const MARGIN = 20, GAP = 18, CORRIDOR = 48;
export const SIGN_H = 30;
const ITEM_W = 116, ROW_H = 140, RUG_PAD = 12, DECOR_GAP = 10, DECOR_ROW = 300;
const FILLERS = 4, MEETING_H = 210; // meeting band: sign row, long whiteboard, long table with chairs

// Things a cluster draws inline besides its seats (see clusterBody in floor.js).
const extras = (z) => z.id === "meeting" ? 3 : 0;

/** Cluster box for a zone: a sign row, then its desks (and racks) in rows. Departments add rug padding. */
export function clusterSize(zone) {
  const items = (zone.seats?.length ?? 0) + (zone.racks?.length ?? 0) + extras(zone);
  const perRow = items <= 4 ? Math.max(1, items) : items <= 9 ? 3 : 4;
  const pad = zone.kind === "dept" ? RUG_PAD : 0;
  const rows = items ? Math.ceil(items / perRow) : 0;
  return {
    width: Math.max(zone.kind === "dept" ? 230 : 170, perRow * ITEM_W - 12) + 2 * pad,
    height: SIGN_H + rows * ROW_H + 2 * pad + (items ? 0 : 20),
    pad, perRow,
  };
}

/** A decor corner: the theme's items flowed into rows ≤ 300 px wide, bottom-aligned per row. */
export function decorSet(items) {
  const rows = [];
  let row = { items: [], width: 0, height: 0 };
  for (const kind of items) {
    const [w, h] = ITEM_SIZE[kind] ?? [30, 30];
    if (row.items.length && row.width + DECOR_GAP + w > DECOR_ROW) { rows.push(row); row = { items: [], width: 0, height: 0 }; }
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

const overlaps = (a, b, g = GAP) => a.x < b.x + b.width + g && b.x < a.x + a.width + g && a.y < b.y + b.height + g && b.y < a.y + a.height + g;
const centre = (r) => ({ x: r.x + r.width / 2, y: r.y + r.height / 2 });
/** Edge-to-edge distance between two boxes (0 when they touch or overlap). */
export const gapBetween = (a, b) => Math.hypot(
  Math.max(0, a.x - (b.x + b.width), b.x - (a.x + a.width)), Math.max(0, a.y - (b.y + b.height), b.y - (a.y + a.height)));

// Candidate corners come from the floor edges, every placed box and an optional target; the cheapest free one
// wins. `minY` is -Infinity on the wide floor, which grows upwards too and is shifted down at the end.
function packer(W, minY) {
  const placed = [];
  const fits = (r) => r.x >= MARGIN && r.x + r.width <= W - MARGIN && r.y >= minY && !placed.some((p) => overlaps(p, r));
  return {
    placed,
    add(r) { placed.push(r); return r; },
    place(width, height, cost, target = null) {
      const xs = new Set([MARGIN, W - MARGIN - width, Math.round((W - width) / 2)]);
      const ys = new Set([Number.isFinite(minY) ? minY : 0]);
      if (target) { xs.add(Math.round(target.x - width / 2)); ys.add(Math.round(target.y - height / 2)); }
      for (const p of placed) {
        xs.add(p.x + p.width + GAP); xs.add(p.x - width - GAP); xs.add(p.x); xs.add(p.x + p.width - width);
        ys.add(p.y + p.height + GAP); ys.add(p.y - height - GAP); ys.add(p.y);
      }
      const cands = [];
      for (const x of xs) for (const y of ys) {
        const r = { x, y, width, height };
        if (r.x >= MARGIN && r.x + width <= W - MARGIN && y >= minY) cands.push([cost(r), x, y]);
      }
      // Ties break on (y, x) so the result never depends on Set order.
      cands.sort((a, b) => a[0] - b[0] || a[2] - b[2] || a[1] - b[1]);
      for (const [, x, y] of cands) { const r = { x, y, width, height }; if (fits(r)) return r; }
      const bottom = Math.max(Number.isFinite(minY) ? minY : 0, ...placed.map((p) => p.y + p.height + GAP));
      return { x: MARGIN, y: bottom, width, height };
    },
  };
}

// Fill the width before growing tall: vertical distance costs more than horizontal.
const dist = (r, t) => { const c = centre(r); return Math.abs(c.x - t.x) + 1.6 * Math.abs(c.y - t.y); };
// Filler plants on the wide floor: plain distance to the centre.
const ringDist = (r, t) => { const c = centre(r); return Math.hypot(c.x - t.x, c.y - t.y); };
// Wing slots around the centre in sidebar order: sides, then above/below, then the corners; then a wider ring.
const SLOTS = [[-1, 0], [1, 0], [0, -1], [0, 1], [-1, -1], [1, -1], [-1, 1], [1, 1]];
const RING_GAP = 380; // room between the centre's rug and a wing above/below it for the centre's own clusters

const cache = { key: null, value: null };

/**
 * @param {{ zones: any[] }} model zones from org() (plus the floor's own meeting room)
 * @param {string[]} order department ids, sidebar order
 * @param {number} width floor width in logical pixels
 */
export function layoutFloor(model, order, width) {
  const W = Math.max(560, Math.floor(width || 980));
  const zones = model.zones ?? [];
  // Rendering re-runs often; geometry only depends on ids, kinds, sizes, order and width.
  const key = JSON.stringify([W, order, zones.map((z) => [z.id, z.kind, z.dept, z.name, z.seats?.length ?? 0, z.racks?.length ?? 0])]);
  if (cache.key === key) return cache.value;

  const depts = order.map((id) => zones.find((z) => z.kind === "dept" && z.dept === id)).filter(Boolean);
  // Wide only when the centre and both first wings fit side by side.
  const top = depts.slice(0, 3).map((z) => clusterSize(z).width);
  const wide = top.reduce((a, b) => a + b, 0) + 2 * MARGIN + 4 * GAP <= W;
  const known = new Set(depts.map((z) => z.dept));
  const pk = packer(W, wide ? -Infinity : MARGIN);
  const zonesOut = [], decorations = [], sets = [];
  const cores = new Map();

  const projects = zones.filter((z) => z.kind === "project");
  const homeOf = (z) => known.has(z.dept) ? z.dept : depts[0]?.dept;
  const owned = new Map(); // dept → its core, decor corner and clusters so far
  const bottom = () => Math.max(MARGIN, ...pk.placed.map((p) => p.y + p.height));
  const topEdge = () => Math.min(...pk.placed.map((p) => p.y));

  const core = (z, r, s) => {
    const out = { id: z.id, kind: "dept", dept: z.dept, x: r.x, y: r.y, width: r.width, height: r.height, pad: s.pad, perRow: s.perRow };
    zonesOut.push(out); cores.set(z.dept, out); owned.set(z.dept, [out]);
  };
  // The themed decor corner goes right under (or beside) its core.
  const decor = (z) => {
    const c = cores.get(z.dept), set = decorSet(themeOf({ id: z.dept, name: z.name }).items);
    if (!set.items.length) return;
    const t = { x: centre(c).x, y: c.y + c.height + GAP + set.height / 2 };
    const r = pk.add(pk.place(set.width, set.height, (q) => dist(q, t)));
    const out = { dept: z.dept, ...r };
    sets.push(out); owned.get(z.dept).push(out);
    for (const it of set.items) decorations.push({ kind: it.kind, dept: z.dept, x: r.x + it.x, y: r.y + it.y, width: it.width, height: it.height });
  };
  // A project grows out from its own department; a spot nearer another department's core or decor corner
  // than to anything of its own is a last resort.
  const project = (d, z) => {
    const mine = owned.get(d.dept), own = centre(cores.get(d.dept));
    const others = [...zonesOut.filter((r) => r.kind === "dept"), ...sets].filter((r) => r.dept !== d.dept);
    const s = clusterSize(z);
    const r = pk.add(pk.place(s.width, s.height, (c) => {
      const near = Math.min(...mine.map((m) => gapBetween(c, m)));
      return dist(c, own) + (others.some((o) => gapBetween(c, o) < near) ? 1e6 : 0);
    }));
    const out = { id: z.id, kind: "project", dept: d.dept, x: r.x, y: r.y, width: r.width, height: r.height, pad: s.pad, perRow: s.perRow };
    zonesOut.push(out); mine.push(out);
  };
  const queues = depts.map((d) => projects.filter((p) => homeOf(p) === d.dept));

  if (depts[0]) { const s = clusterSize(depts[0]); core(depts[0], pk.add({ x: Math.round((W - s.width) / 2), y: wide ? 0 : MARGIN, width: s.width, height: s.height }), s); }
  const mid = depts[0] ? centre(cores.get(depts[0].dept)) : { x: W / 2, y: 0 };
  if (wide) {
    // Wings in ring slots around the centre, then every decor corner, then projects round robin (one cluster
    // per department per round) so the centre cannot take the wings' near spots.
    const c0 = cores.get(depts[0].dept);
    depts.slice(1).forEach((z, k) => {
      const s = clusterSize(z), [sx, sy] = SLOTS[k % SLOTS.length], ring = 1 + Math.floor(k / SLOTS.length);
      const t = {
        x: sx ? mid.x + sx * (W / 2 - MARGIN - s.width / 2) : mid.x,
        y: mid.y + sy * ring * (c0.height / 2 + RING_GAP + s.height / 2),
      };
      core(z, pk.add(pk.place(s.width, s.height, (c) => dist(c, t), t)), s);
    });
    depts.forEach(decor);
    for (let round = 0; queues.some((q) => q.length > round); round++) depts.forEach((d, i) => { if (queues[i][round]) project(d, queues[i][round]); });
  } else {
    // Narrow: department by department, each wing block below everything so far, behind a corridor.
    depts.forEach((z, i) => {
      if (i > 0) {
        const s = clusterSize(z), top = bottom() + CORRIDOR, t = { x: i % 2 ? W / 4 : (3 * W) / 4, y: top + s.height / 2 };
        core(z, pk.add(pk.place(s.width, s.height, (c) => dist(c, t))), s);
      }
      decor(z);
      for (const p of queues[i]) project(z, p);
    });
  }

  // 5. Plants in leftover gaps (never outside the floor's current contents).
  for (let i = 0; i < FILLERS; i++) {
    const [w, h] = ITEM_SIZE.plant, floorEnd = bottom(), floorTop = topEdge();
    // Spread out: a spot within 200 px of another filler plant is a last resort.
    const fillers = decorations.filter((d) => d.dept === null);
    const spread = (c) => (fillers.some((f) => gapBetween(c, f) < 200) ? 1e5 : 0);
    const r = pk.place(w, h, wide ? (c) => ringDist(c, mid) + spread(c) : (c) => c.y * 2 + c.x * 0.01 + spread(c));
    if (r.y + h > floorEnd || r.y < floorTop) break;
    pk.add(r);
    decorations.push({ kind: "plant", dept: null, x: r.x, y: r.y, width: w, height: h });
  }

  // Work area: wide, it grows in both directions so the centre department sits exactly in its middle.
  const any = pk.placed.length > 0;
  const half = any ? Math.max(mid.y - topEdge(), bottom() - mid.y) : 0;
  const top0 = !any ? MARGIN : wide ? mid.y - half : topEdge(), bottom0 = !any ? MARGIN : wide ? mid.y + half : bottom();

  // Meeting room across the top (right under the wall), lounge across the bottom; the work area between.
  const meeting = zones.find((v) => v.id === "meeting"), lounge = zones.find((v) => v.id === "shared"), bandW = W - 2 * MARGIN;
  const shift = Math.round(MARGIN + (meeting ? MEETING_H + CORRIDOR : 0) - top0);
  for (const r of [...zonesOut, ...decorations, ...sets]) r.y += shift;
  if (meeting) zonesOut.push({ id: meeting.id, kind: "shared", dept: "shared", x: MARGIN, y: MARGIN, width: bandW, height: MEETING_H, pad: 0, perRow: 1 });
  let height = Math.round(bottom0 + shift) + MARGIN;
  if (lounge) {
    const set = decorSet(LOUNGE.items), seatsW = bandW - set.width - GAP, y = Math.round(bottom0 + shift) + CORRIDOR;
    const perRow = Math.max(1, Math.floor((seatsW + 12) / ITEM_W)), rows = Math.max(1, Math.ceil((lounge.seats?.length ?? 0) / perRow));
    const h = Math.max(SIGN_H + rows * ROW_H, SIGN_H + set.height);
    zonesOut.push({ id: lounge.id, kind: "shared", dept: "shared", x: MARGIN, y, width: seatsW, height: h, pad: 0, perRow });
    for (const it of set.items) decorations.push({ kind: it.kind, dept: "shared", x: MARGIN + seatsW + GAP + it.x, y: y + h - set.height + it.y, width: it.width, height: it.height });
    height = y + h + MARGIN;
  }
  const value = { width: W, height, wide, zones: zonesOut, decorations, sets };
  cache.key = key; cache.value = value;
  return value;
}

const inside = (r, x, y) => x >= r.x && x <= r.x + r.width && y >= r.y && y <= r.y + r.height;

/** The department zone a point drops onto: its sign/rug, its decor corner or one of its projects (not `skipId`). */
export function zoneAt(layout, x, y, skipId = null) {
  const hit = layout.zones.find((r) => r.id !== skipId && (r.kind === "dept" || r.kind === "project") && inside(r, x, y))
    ?? layout.sets.find((s) => inside(s, x, y));
  if (!hit) return null;
  return layout.zones.find((r) => r.kind === "dept" && r.dept === hit.dept)?.id ?? null;
}

/** Where a dropped project moves: a department id, or null for "do nothing" (demo, no target, same place). */
export function dropDecision({ project, target, layout, demo }) {
  if (demo || !project || project.kind !== "project" || !project.space || !target) return null;
  const dept = layout.zones.find((r) => r.id === target)?.dept;
  return dept && dept !== project.dept ? dept : null;
}
