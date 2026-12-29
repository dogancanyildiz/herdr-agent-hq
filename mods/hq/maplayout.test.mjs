import { test } from "node:test";
import assert from "node:assert/strict";
import { CARD, between, boxOf, cellAt, dropCard, gridFor, inheritPlaces, parsePlaces, pinPlaces, placeCards, prunePlaces, spanCard } from "./maplayout.js";

const none = { size: "m", places: {} }, hub = ["dravcore", "mail", "cargo", "hq", "dev"].map((b) => ({ a: "ops", b }));
const keys = ["yorunge", "dravcore", "mail", "cargo", "ops", "hq", "dev", "kenet", "social", "ikonia"];
const some = (n) => Array.from({ length: n }, (_, i) => `n${i}`);
const cells = (at) => [...at.values()].map((c) => `${c.c},${c.r}`);

test("the busiest talker stands in the middle, its partners around it, nobody shares a cell", () => {
  const g = gridFor(some(keys.length), none, 1200, 800), at = placeCards(keys, hub, none, g), o = at.get("ops");
  assert.equal(at.size, keys.length); assert.equal(new Set(cells(at)).size, keys.length);
  assert.ok(o.c > 0 && o.c < g.cols - 1 && o.r > 0 && o.r < g.rows - 1, JSON.stringify([o, g]));
  const d = (k) => Math.hypot(at.get(k).c - o.c, at.get(k).r - o.r), avg = (l) => l.reduce((n, k) => n + d(k), 0) / l.length;
  assert.ok(avg(hub.map((l) => l.b)) < avg(["yorunge", "kenet", "social", "ikonia"]));
});

test("a new project moves nobody and stands by the one it talks to", () => {
  const g = gridFor(some(11), none, 1200, 800), first = placeCards(keys, hub, none, g), store = pinPlaces(none, first, g);
  const next = placeCards(["new", ...keys], [...hub, { a: "new", b: "social" }], store, g);
  for (const k of keys) assert.deepEqual(next.get(k), first.get(k), k);
  const s = next.get("social"), n = next.get("new"), free = (c) => !keys.some((k) => first.get(k).c === c.c && first.get(k).r === c.r);
  const best = Math.min(...Array.from({ length: g.cols * g.rows }, (_, i) => ({ c: i % g.cols, r: Math.floor(i / g.cols) })).filter(free).map((c) => Math.hypot(c.c - s.c, c.r - s.r)));
  assert.ok(Math.hypot(n.c - s.c, n.r - s.r) <= best + 1.5);
});

test("a dropped card snaps to the cell; the one that stood there takes the old place", () => {
  const g = gridFor(some(4), none, 900, 600), at = placeCards(["a", "b"], [], none, g), store = pinPlaces(none, at, g);
  const after = placeCards(["a", "b"], [], dropCard(store, at, g, "a", at.get("b")), g);
  assert.deepEqual(after.get("a"), at.get("b")); assert.deepEqual(after.get("b"), at.get("a"));
  const empty = { c: 1, r: 1 };
  assert.deepEqual(placeCards(["a", "b"], [], dropCard(store, at, g, "a", empty), g).get("a"), { ...empty, w: 1, h: 1 });
});

test("smaller and larger windows keep everybody, apart, inside, and come back to the same places", () => {
  const big = gridFor(some(10), none, 1800, 900), at = placeCards(keys, hub, none, big), store = pinPlaces(none, at, big);
  for (const [w, h] of [[1800, 900], [700, 640], [420, 900], [700, 300]]) {
    const g = gridFor(some(10), none, w, h), now = placeCards(keys, hub, store, g), boxes = [...now.values()].map((c) => boxOf(c, w, h, g));
    assert.equal(new Set(cells(now)).size, 10, `${w}x${h}`);
    for (const [i, a] of boxes.entries()) {
      assert.ok(a.x >= 0 && a.y >= 0 && a.x + a.w <= w + 0.01 && a.y + a.h <= h + 0.01 && a.h > 0, `${w}x${h} ${JSON.stringify(a)}`);
      for (const b of boxes.slice(i + 1)) assert.ok(a.x + a.w <= b.x || b.x + b.w <= a.x || a.y + a.h <= b.y || b.y + b.h <= a.y, `${w}x${h}`);
    }
  }
  assert.deepEqual([...placeCards(keys, hub, store, big)].sort(), [...at].sort());
});

test("the order agents are listed in changes nothing once places are saved", () => {
  const g = gridFor(some(10), none, 700, 640), store = pinPlaces(none, placeCards(keys, hub, none, gridFor(some(10), none, 1800, 900)), gridFor(some(10), none, 1800, 900));
  assert.deepEqual([...placeCards(keys, hub, store, g)].sort(), [...placeCards([...keys].reverse(), hub, store, g)].sort());
});

test("full cards while they fit, short ones in a crowd", () => {
  assert.equal(gridFor(some(10), none, 1200, 800).low, false); assert.equal(gridFor(some(40), none, 1200, 800).low, true);
  assert.equal(boxOf({ c: 0, r: 0 }, 1200, 800, gridFor(some(10), none, 1200, 800)).h, CARD.h);
});

test("broken and dead places are dropped", () => {
  assert.deepEqual(parsePlaces({ places: { a: { x: 0.5, y: 0.5 }, b: { x: 9, y: 0 }, c: null, d: { x: "1", y: 0 } } }), { size: "m", places: { a: { x: 0.5, y: 0.5 } } });
  for (const bad of [null, 3, "x", { places: 4 }]) assert.deepEqual(parsePlaces(bad), none);
  const store = { size: "m", places: { a: { x: 0.1, y: 0.1 }, b: { x: 0.2, y: 0.2 } } };
  assert.equal(prunePlaces(store, () => true), store); assert.deepEqual(Object.keys(prunePlaces(store, (k) => k === "a").places), ["a"]);
  const at = placeCards(["a"], [], store, gridFor(some(1), none, 500, 500)); assert.equal(pinPlaces(store, at, gridFor(some(1), none, 500, 500)), store);
});

test("a line starts and ends outside the cards; the pointer finds its cell", () => {
  const a = { x: 0, y: 0, w: 100, h: 50 }, b = { x: 300, y: 0, w: 100, h: 50 };
  assert.deepEqual(between(a, b), [[106, 25], [294, 25]]); assert.equal(between(a, { ...b, x: 104 }), null);
  const g = { cols: 4, rows: 3 };
  assert.deepEqual([cellAt(399, 299, 400, 300, g), cellAt(-5, 900, 400, 300, g)], [{ c: 3, r: 2 }, { c: 0, r: 2 }]);
});

test("a stretched card covers whole cells, pushes its neighbours aside and gives the room back", () => {
  for (const [w, h] of [[1200, 800], [700, 640]]) {
    const g = gridFor(keys, none, w, h), at = placeCards(keys, hub, none, g), store = pinPlaces(none, at, g), wide = spanCard(store, at, g, "ops", 2, 2);
    const g2 = gridFor(keys, wide, w, h), now = placeCards(keys, hub, wide, g2), all = [...now.values()].flatMap((c) => Array.from({ length: c.w * c.h }, (_, i) => `${c.c + (i % c.w)},${c.r + Math.floor(i / c.w)}`));
    assert.equal(now.size, 10); assert.equal(new Set(all).size, all.length, "no cell twice"); assert.ok(now.get("ops").w * now.get("ops").h > 1);
    assert.ok([...now.values()].every((c) => c.c + c.w <= g2.cols && c.r + c.h <= g2.rows));
    const back = spanCard(wide, now, g2, "ops", 1, 1); assert.deepEqual(back, store);
    assert.deepEqual([...placeCards(keys, hub, back, g)].sort(), [...at].sort());
  }
});

test("a span stays inside the grid and within three cells", () => {
  const g = { cols: 4, rows: 4, k: 1, low: false }, at = new Map([["a", { c: 2, r: 0, w: 1, h: 1 }]]);
  const p = spanCard(none, at, g, "a", 9, 9).places.a; assert.deepEqual([p.w, p.h], [2, 3]);
  assert.deepEqual(parsePlaces({ size: "xl", places: { a: { x: 0, y: 0, w: 99, h: 1.5 } } }), { size: "m", places: { a: { x: 0, y: 0 } } });
});

test("larger cards for all take fewer columns", () => {
  const of = (size) => { const g = gridFor(keys, { size, places: {} }, 1200, 900); return [g.cols, boxOf({ c: 0, r: 0 }, 1200, 900, g).w]; };
  assert.ok(of("l")[0] < of("s")[0]); assert.ok(of("l")[1] > of("m")[1] && of("m")[1] > of("s")[1]);
});

test("a newcomer leaves a resting agent's place alone; a new tab takes its project's old place", () => {
  const g = gridFor(keys, none, 1200, 800), store = pinPlaces(none, placeCards(keys, [], none, g), g), awake = keys.filter((k) => k !== "social");
  const at = placeCards([...awake, "new"], [], store, g), both = pinPlaces(store, at, g);
  assert.notDeepEqual(at.get("new"), placeCards(keys, [], store, g).get("social"));
  for (const k of keys) assert.deepEqual(placeCards([...keys, "new"], [], both, g).get(k), placeCards(keys, [], store, g).get(k), k);
  const s = { size: "m", places: { "sp/t1": { x: 0.1, y: 0.1, w: 2 }, "sq/t2": { x: 0.5, y: 0.5 } } };
  const next = inheritPlaces(s, [{ key: "sp/t9", spaceId: "sp" }, { key: "sq/t2", spaceId: "sq" }, { key: "sq/t3", spaceId: "sq" }]);
  assert.deepEqual(next.places, { "sp/t9": { x: 0.1, y: 0.1, w: 2 }, "sq/t2": { x: 0.5, y: 0.5 } });
  assert.equal(inheritPlaces(next, [{ key: "sp/t9", spaceId: "sp" }]), next);
});

test("an open tab without its agent keeps its place; a split agent takes its own tab's", () => {
  const a = { x: 0.1, y: 0.1, w: 3 }, b = { x: 0.6, y: 0.6 }, n = (key) => ({ key, spaceId: "sp" });
  const s = { size: "m", places: { "sp/a": a } };
  assert.equal(inheritPlaces(s, [n("sp/c")], ["sp/a", "sp/c"]), s);
  assert.deepEqual(inheritPlaces(s, [n("sp/c")], ["sp/c"]).places, { "sp/c": a });
  const split = inheritPlaces({ size: "m", places: { "sp/old": b, "sp/o": a } }, [n("sp/o/a1"), n("sp/o/a2")], ["sp/o"]);
  assert.deepEqual(split.places, { "sp/o/a1": a, "sp/o/a2": b });
  assert.deepEqual(inheritPlaces({ size: "m", places: { "sp/o/a1": a } }, [n("sp/o")], ["sp/o"]).places, { "sp/o": a });
});

test("cards of any size never share a cell or leave the grid", () => {
  let seed = 7; const rnd = (n) => { seed = (seed * 16807) % 2147483647; return seed % n; };
  for (let i = 0; i < 400; i += 1) {
    const list = some(1 + rnd(16)), store = { size: ["s", "m", "l"][rnd(3)], places: Object.fromEntries(list.filter(() => rnd(4)).map((k) => [k, { x: rnd(101) / 100, y: rnd(101) / 100, w: 1 + rnd(3), h: 1 + rnd(3) }])) };
    const g = gridFor(list, store, 300 + rnd(1500), 200 + rnd(900)), at = placeCards(list, [], store, g), used = [...at.values()].flatMap((c) => Array.from({ length: c.w * c.h }, (_, j) => `${c.c + (j % c.w)},${c.r + Math.floor(j / c.w)}`));
    assert.equal(at.size, list.length, `everybody placed ${i}`); assert.equal(new Set(used).size, used.length); assert.ok([...at.values()].every((c) => c.c + c.w <= g.cols && c.r + c.h <= g.rows));
  }
});
