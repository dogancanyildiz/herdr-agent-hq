import { test } from "node:test";
import assert from "node:assert/strict";
import { SIZES, bounds, detail, fit, layout, parseStore, prune, tidy, zoomAt } from "./canvaslayout.js";
import { pinned, resizeAll, resizeCard } from "./canvaslayout.js";

const frame = (id, ...cards) => ({ id, cards: cards.map((address) => ({ address })) });
const EMPTY = parseStore(null), CARD = { w: SIZES.m.w, h: SIZES.m.h };
const hit = (a, b) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
const noOverlap = (boxes) => boxes.forEach((a, i) => boxes.slice(i + 1).forEach((b) => assert.ok(!hit(a, b), JSON.stringify([a, b]))));
const card = (c) => ({ ...c, ...CARD });
const at = (out, address) => { const { x, y } = out.cards.find((c) => c.address === address); return { x, y }; };

test("nothing saved: cards sit inside their frame and nothing overlaps", () => {
  const out = layout([frame("a", "t1", "t2", "t3", "t4", "t5"), frame("b", "t6"), frame("c")], EMPTY);
  noOverlap(out.frames); noOverlap(out.cards.map(card));
  for (const c of out.cards) {
    const f = out.frames.find((x) => x.id === c.frame);
    assert.ok(c.x >= f.x && c.y >= f.y && c.x + CARD.w <= f.x + f.w && c.y + CARD.h <= f.y + f.h);
  }
  assert.equal(out.frames.length, 3, "an empty project still has a frame");
});

test("nothing saved: many small projects make a block shaped like a window, not a strip", () => {
  const { w, h } = bounds(layout(Array.from({ length: 16 }, (_, i) => frame(`p${i}`, `t${i}`)), EMPTY).frames);
  assert.ok(w / h > 1 && w / h < 2.6, `${w} x ${h}`);
});

test("a saved place never moves when cards and frames arrive", () => {
  const store = parseStore({ frames: { a: { x: 500, y: 40 } }, cards: { t1: { x: 400, y: 300 } } });
  const before = layout([frame("a", "t1")], store), after = layout([frame("z", "t8"), frame("a", "t0", "t1", "t2")], store);
  assert.deepEqual(at(after, "t1"), at(before, "t1"));
  noOverlap(after.frames); noOverlap(after.cards.map(card));
});

test("a card dragged past the frame's corner grows the frame and leaves its neighbours still", () => {
  const frames = [frame("a", "t1", "t2")], base = layout(frames, EMPTY);
  const store = { ...EMPTY, frames: { a: { x: base.frames[0].x, y: base.frames[0].y } }, cards: { t1: { x: -200, y: -150 }, t2: { x: 340, y: 50 } } };
  const out = layout(frames, store), f = out.frames[0];
  assert.ok(f.x < base.frames[0].x && f.y < base.frames[0].y);
  assert.deepEqual(at(out, "t2"), { x: base.frames[0].x + 340, y: base.frames[0].y + 50 });
});

test("a card that moved to another project is laid out afresh there, not on top of another card", () => {
  const store = parseStore({ frames: {}, cards: { t1: { x: 14, y: 48, f: "a" }, t2: { x: 14, y: 48, f: "b" } } });
  const out = layout([frame("a"), frame("b", "t1", "t2")], store);
  noOverlap(out.cards.map(card));
  const b = out.frames.find((f) => f.id === "b");
  assert.deepEqual(at(out, "t2"), { x: b.ox + 14, y: b.oy + 48 }, "the one that was there stays");
});

test("zoomAt keeps the point under the pointer and stays within 15% and 200%", () => {
  const view = { x: 120, y: -40, z: 0.8 }, world = (v) => [(300 - v.x) / v.z, (200 - v.y) / v.z];
  for (const z of [0.3, 1.7, 50, 0.001]) {
    const next = zoomAt(view, z, 300, 200);
    world(next).forEach((v, i) => assert.ok(Math.abs(v - world(view)[i]) < 1e-6));
    assert.ok(next.z >= 0.15 && next.z <= 2);
  }
  assert.deepEqual(zoomAt(view, NaN, 300, 200), view);
});

test("fit shows everything, centred", () => {
  const box = { x: -100, y: 50, w: 3000, h: 1000 }, v = fit(box, 1200, 800);
  assert.ok(box.x * v.z + v.x >= 0 && (box.x + box.w) * v.z + v.x <= 1200);
  assert.ok(Math.abs((box.x + box.w / 2) * v.z + v.x - 600) < 1e-6 && Math.abs((box.y + box.h / 2) * v.z + v.y - 400) < 1e-6);
  assert.ok(fit({ x: 0, y: 0, w: 10, h: 10 }, 1200, 800).z <= 1, "a lone card is not blown up");
  assert.deepEqual(bounds([]), { x: 0, y: 0, w: 0, h: 0 });
  assert.ok(Number.isFinite(fit(bounds([]), 1200, 800).z));
});

test("tidy forgets the saved places and separates frames that overlapped", () => {
  const frames = [frame("a", "t1"), frame("b", "t2")];
  const out = layout(frames, tidy());
  noOverlap(out.frames);
  assert.deepEqual(tidy(), EMPTY);
});

test("prune drops closed local cards and gone frames, keeps an unreachable machine's", () => {
  const store = parseStore({ frames: { a: { x: 1, y: 1 }, gone: { x: 2, y: 2 } }, cards: { t1: { x: 1, y: 1 }, t2: { x: 1, y: 1 }, "vps/t3": { x: 1, y: 1 }, "up/t4": { x: 1, y: 1 } }, view: { x: 1, y: 2, z: 1 } });
  const next = prune(store, new Set(["t1"]), new Set(["a"]), new Set(["vps"]));
  assert.deepEqual(Object.keys(next.cards), ["t1", "vps/t3"]);
  assert.deepEqual(next.view, store.view);
  assert.deepEqual(Object.keys(next.frames), ["a", "gone"], "frames of an offline machine's space cannot be told apart: kept");
  assert.deepEqual(Object.keys(prune(store, new Set(["t1"]), new Set(["a"]), new Set()).frames), ["a"]);
});

test("a broken store opens as an empty one, good entries survive bad ones", () => {
  for (const bad of [undefined, 3, "x", [], { frames: 4, cards: null, view: { x: "a" } }]) assert.deepEqual(parseStore(bad), EMPTY);
  assert.deepEqual(parseStore({ cards: { t1: { x: 1, y: 2 }, t2: { x: null, y: 1 }, t3: 5 }, view: { x: 0, y: 0, z: 0 } }), { ...EMPTY, cards: { t1: { x: 1, y: 2 } } });
});

test("detail thresholds", () => assert.deepEqual([0.41, 0.42, 0.84, 0.85].map(detail), ["far", "mid", "mid", "near"]));

test("no size step puts one hand-placed project on another", () => {
  const frames = Array.from({ length: 6 }, (_, i) => ({ id: `f${i}`, cards: Array.from({ length: (i % 4) + 1 }, (_, j) => ({ address: `t${i}-${j}` })) }));
  for (const size of ["s", "m", "l"]) {
    let store = parseStore({ size }); store = pinned(store, layout(frames, store)); for (const f of Object.values(store.frames)) f.m = true;
    for (const to of size === "s" ? ["m", "l"] : size === "m" ? ["l", "s"] : ["m"]) {
      const { frames: got, cards } = layout(frames, resizeAll(store, to, { x: 0, y: 0, z: 1 }, 100, 100));
      for (const list of [got, cards]) for (const a of list) for (const b of list) if (a !== b) assert.ok(a.x >= b.x + b.w || b.x >= a.x + a.w || a.y >= b.y + b.h || b.y >= a.y + a.h, `${size} to ${to}: ${a.id ?? a.address} on ${b.id ?? b.address}`);
    }
  }
});

test("a card's size has limits, and a broken one is ignored", () => {
  const f = [{ id: "a", cards: [{ address: "t" }] }], s = pinned(EMPTY, layout(f, EMPTY)), size = (w, h) => { const c = layout(f, resizeCard(s, layout(f, s).cards, "t", w, h)).cards[0]; return [c.w, c.h]; };
  assert.deepEqual([size(1, 1), size(9999, 9999)], [[240, 140], [1200, 1000]]);
  assert.equal(layout(f, parseStore({ size: "m", cards: { t: { x: 1, y: 1, w: "x", h: 5 } } })).cards[0].w, CARD.w);
});
