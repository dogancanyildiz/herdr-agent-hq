import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { layoutFloor, zoneAt, dropDecision, clusterSize, decorSet, gapBetween, MARGIN } from "./floorlayout.js";
import { themeOf, ITEM_SIZE, THEMES, OFFICE, LOUNGE } from "./floorthemes.js";

const dept = (id, n = 2, name = id) => ({ id: `dept:${id}`, kind: "dept", dept: id, name, seats: Array(n).fill({}), racks: [] });
const project = (id, d, n = 2) => ({ id, kind: "project", dept: d, space: `s-${id}`, seats: Array(n).fill({}), racks: [] });
const model = { zones: [
  dept("development", 2, "Development"), dept("ops", 1, "Ops"), dept("sec", 1, "Cyber Security"), dept("design", 0, "Tasarım"),
  ...[2, 6, 1, 3, 2, 2, 4].map((n, i) => project(`d${i}`, "development", n)),
  project("o1", "ops"), project("s1", "sec", 3), project("t1", "design"), project("orphan", "gone"),
  { id: "shared", kind: "shared", dept: "shared", seats: [{}, {}] }, { id: "meeting", kind: "shared", dept: "shared", seats: [] },
] };
const order = ["development", "ops", "sec", "design"];
const byId = (l) => Object.fromEntries(l.zones.map((z) => [z.id, z]));
const cx = (r) => r.x + r.width / 2;
const everything = (l) => [...l.zones.map((z) => ({ ...z, what: z.id })), ...l.decorations.map((d, i) => ({ ...d, what: `${d.kind}#${i}` }))];
const noOverlap = (l) => {
  const all = everything(l);
  for (let i = 0; i < all.length; i++) for (let j = i + 1; j < all.length; j++) {
    const a = all[i], b = all[j];
    assert.ok(a.x + a.width <= b.x || b.x + b.width <= a.x || a.y + a.height <= b.y || b.y + b.height <= a.y, `${a.what} overlaps ${b.what}`);
  }
  for (const z of all) assert.ok(z.x >= 0 && z.x + z.width <= l.width && z.y >= 0 && z.y + z.height <= l.height, `${z.what} leaves the floor`);
};
// Own department's areas (core, decor corner, sibling clusters) are nearer than any other department's core or corner.
const nearOwn = (l, pid) => {
  const p = byId(l)[pid];
  const mine = [...l.zones.filter((z) => z.dept === p.dept && z.id !== pid && z.kind !== "shared"), ...l.sets.filter((s) => s.dept === p.dept)];
  const others = [...l.zones.filter((z) => z.kind === "dept" && z.dept !== p.dept), ...l.sets.filter((s) => s.dept !== p.dept)];
  const own = Math.min(...mine.map((m) => gapBetween(p, m))), other = Math.min(...others.map((o) => gapBetween(p, o)));
  assert.ok(own <= other, `${pid} is nearer another department (${own} > ${other})`);
};

test("wide floor: the first department sits in the exact middle, the rest ring it in sidebar order", () => {
  const ring = { zones: [dept("development", 2, "Development"), ...["ops", "sec", "design", "sales", "hr", "data"].map((id) => dept(id, 1)),
    ...[2, 6, 1, 3].map((n, i) => project(`d${i}`, "development", n)), project("o1", "ops"),
    { id: "shared", kind: "shared", dept: "shared", seats: [{}] }, { id: "meeting", kind: "shared", dept: "shared", seats: [] }] };
  const ids = ["development", "ops", "sec", "design", "sales", "hr", "data"];
  for (const w of [1400, 1800]) {
    const l = layoutFloor(ring, ids, w), z = byId(l), c = z["dept:development"];
    const cy = (r) => r.y + r.height / 2;
    assert.ok(l.wide);
    // The middle of the work area between the meeting room (top) and the lounge (bottom).
    const mid = (z.meeting.y + z.meeting.height + z.shared.y) / 2;
    assert.ok(Math.abs(cx(c) - w / 2) <= 1 && Math.abs(cy(c) - mid) <= 1, `centre off the middle at ${w}`);
    const d = (id) => ({ dx: cx(z[`dept:${id}`]) - cx(c), dy: cy(z[`dept:${id}`]) - cy(c) });
    const side = (v) => Math.abs(v.dy) < c.height, column = (v) => Math.abs(v.dx) < c.width;
    assert.ok(d("ops").dx < 0 && side(d("ops")), "2nd: left");
    assert.ok(d("sec").dx > 0 && side(d("sec")), "3rd: right");
    assert.ok(d("design").dy < 0 && column(d("design")), "4th: above");
    assert.ok(z["dept:design"].y + z["dept:design"].height <= c.y - 300, "a wing above leaves room for the centre's ring");
    assert.ok(d("sales").dy > 0 && column(d("sales")), "5th: below");
    assert.ok(d("hr").dx < 0 && d("hr").dy < 0, "6th: top-left corner");
    assert.ok(d("data").dx > 0 && d("data").dy < 0, "7th: top-right corner");
    noOverlap(l);
    const dev = ["d0", "d1", "d2", "d3"].map((id) => z[id]);
    assert.ok(dev.some((p) => cy(p) < cy(c)) && dev.some((p) => cy(p) > cy(c)), "the centre's projects ring it (above and below)");
  }
  const r = byId(layoutFloor(model, ["sec", "development", "ops", "design"], 1400));
  assert.ok(Math.abs(cx(r["dept:sec"]) - 700) <= 1, "reordering moves another department to the centre");
  noOverlap(layoutFloor(model, order, 1400));
});

test("projects spread around their own department and fill the width before growing tall", () => {
  const l = layoutFloor(model, order, 1400), z = byId(l);
  for (const id of ["d0", "d1", "d2", "d3", "d4", "d5", "d6", "o1", "s1", "t1", "orphan"]) nearOwn(l, id);
  assert.equal(z.orphan.dept, "development", "a project of an unknown department joins the centre");
  const dev = ["d0", "d1", "d2", "d3", "d4", "d5", "d6"].map((id) => z[id]);
  assert.ok(dev.some((p) => cx(p) < cx(z["dept:development"])) && dev.some((p) => cx(p) > cx(z["dept:development"])), "left and right of the centre");
  assert.ok(z.shared && z.meeting, "lounge and meeting room are placed");
  assert.ok(l.decorations.some((d) => d.dept === "shared" && d.kind === "couch"), "the lounge has its sofa");
});

test("a crowded centre never settles next to an empty wing; filler plants stay inside the floor", () => {
  const crowd = { zones: [dept("development", 4, "Development"), dept("ops", 1, "Ops"), dept("sec", 1, "Cyber Security"),
    ...Array.from({ length: 12 }, (_, i) => project(`c${i}`, "development", 3))] };
  const l = layoutFloor(crowd, ["development", "ops", "sec"], 1400);
  for (let i = 0; i < 12; i++) nearOwn(l, `c${i}`);
  const boxes = [...l.zones, ...l.sets];
  const end = Math.max(...boxes.map((z) => z.y + z.height)), start = Math.min(...boxes.map((z) => z.y));
  for (const d of l.decorations.filter((v) => v.dept === null)) assert.ok(d.y + d.height <= end && d.y >= start, "filler outside the floor's contents");
  const fill = l.decorations.filter((v) => v.dept === null);
  for (let i = 0; i < fill.length; i++) for (let j = i + 1; j < fill.length; j++) assert.ok(gapBetween(fill[i], fill[j]) >= 200, "filler plants bunch up");
});

test("sweep: at every width and crowding, each project is nearer its own department", () => {
  for (const w of [560, 760, 900, 1000, 1100, 1200, 1400, 1800]) for (const n of [3, 14]) for (const m of [1, 3]) {
    const zones = [dept("development", 4), dept("ops", 1), dept("sec", 1), dept("hr", 0),
      ...Array.from({ length: n }, (_, i) => project(`c${i}`, "development", 1 + (i % 5))),
      ...Array.from({ length: m }, (_, i) => project(`o${i}`, "ops", 2)), ...Array.from({ length: m }, (_, i) => project(`h${i}`, "hr", 3))];
    const l = layoutFloor({ zones }, ["development", "ops", "sec", "hr"], w);
    for (const p of l.zones.filter((z) => z.kind === "project")) nearOwn(l, p.id);
    noOverlap(l);
  }
});

test("meeting room spans the top under the wall, the lounge spans the bottom, everything else between", () => {
  for (const w of [560, 900, 1400, 1800]) {
    const l = layoutFloor(model, order, w), z = byId(l);
    assert.equal(z.meeting.y, MARGIN, `meeting at the top (${w})`);
    assert.equal(z.meeting.width, w - 2 * MARGIN, "meeting spans the floor");
    assert.equal(z.shared.y + z.shared.height, l.height - MARGIN, `lounge at the bottom (${w})`);
    const work = [...l.zones.filter((v) => v.kind !== "shared"), ...l.decorations.filter((d) => d.dept !== "shared")];
    for (const r of work) assert.ok(r.y >= z.meeting.y + z.meeting.height && r.y + r.height <= z.shared.y, `${r.id ?? r.kind} outside the work area (${w})`);
    const loungeDecor = l.decorations.filter((d) => d.dept === "shared").map((d) => d.kind).sort();
    assert.deepEqual(loungeDecor, ["coffee", "coffeetable", "cooler", "couch"]);
    for (const d of l.decorations.filter((v) => v.dept === "shared")) assert.ok(d.y >= z.shared.y && d.x + d.width <= w - MARGIN, "lounge decor inside the band");
    assert.ok(!l.decorations.some((d) => d.dept === "development"), "nothing left beside Development: its whiteboard, table and plants moved to the meeting room");
    noOverlap(l);
  }
});

test("narrow floor stacks the wings below the centre; every width stays inside, without overlaps", () => {
  // Wide exactly when the three top departments fit side by side (here 3 × 254 + 2 × 20 + 4 × 18 = 874).
  assert.equal(layoutFloor(model, order, 873).wide, false);
  assert.equal(layoutFloor(model, order, 874).wide, true);
  for (const w of [560, 760, 870]) {
    const l = layoutFloor(model, order, w), z = byId(l);
    assert.equal(l.wide, false);
    for (const id of ["dept:ops", "dept:sec", "dept:design"]) assert.ok(z[id].y >= z["dept:development"].y + z["dept:development"].height, `${id} at ${w}`);
    noOverlap(l);
  }
  noOverlap(layoutFloor(model, order, 1800));
});

test("layout is deterministic (recomputed, not only cached)", () => {
  const a = structuredClone(layoutFloor(model, order, 1400));
  layoutFloor(model, order, 900);
  assert.deepEqual(layoutFloor(model, order, 1400), a);
});

test("cluster and decor sizes", () => {
  assert.equal(clusterSize({ kind: "project", seats: [{}, {}] }).width, 220);
  assert.equal(clusterSize({ kind: "project", seats: Array(6).fill({}) }).perRow, 3);
  assert.ok(clusterSize({ kind: "dept", seats: [{}] }).width > clusterSize({ kind: "project", seats: [{}] }).width, "rug padding");
  const set = decorSet(THEMES[0].items);
  for (const it of set.items) assert.ok(it.x + it.width <= 300 && it.y + it.height <= set.height);
});

test("theme table: EN and TR keywords, whole-word short keys, fallback office", () => {
  const theme = (id, name) => themeOf({ id, name }).id;
  assert.equal(theme("development", "Development"), "development");
  assert.equal(theme("ops", "Ops"), "ops");
  assert.equal(theme("devops", "DevOps"), "ops");
  assert.equal(theme("cyber-security", "Cyber Security"), "security");
  assert.equal(theme("siber-guvenlik", "Siber Güvenlik"), "security");
  assert.equal(theme("x", "Tasarım"), "design");
  assert.equal(theme("x", "Designers"), "design");
  assert.equal(theme("x", "Satış"), "sales");
  assert.equal(theme("x", "Müşteri Destek"), "support");
  assert.equal(theme("x", "İK"), "hr");
  assert.equal(theme("x", "Human Resources"), "hr");
  assert.equal(theme("x", "Veri Ekibi"), "data");
  assert.equal(theme("hardware", "Hardware"), "office");
  assert.equal(theme("x", "Kitchen"), OFFICE.id);
});

test("every decor kind has a size and a drawing", () => {
  const src = readFileSync(new URL("decor.js", import.meta.url), "utf8");
  for (const kind of new Set([...THEMES.flatMap((t) => t.items), ...OFFICE.items, ...LOUNGE.items])) {
    assert.ok(ITEM_SIZE[kind], `${kind} has no size`);
    assert.match(src, new RegExp(`\\n  ${kind}: \\(\\) =>`), `${kind} is not drawn`);
  }
  assert.doesNotMatch(src, /\.id\(/, "decor takes no clicks");
});

test("drop hit testing finds the department via its rug, decor corner or projects", () => {
  const l = layoutFloor(model, order, 1400), z = byId(l);
  assert.equal(zoneAt(l, z["dept:ops"].x + 4, z["dept:ops"].y + 4), "dept:ops");
  assert.equal(zoneAt(l, z.o1.x + 4, z.o1.y + 4), "dept:ops");
  assert.equal(zoneAt(l, z.o1.x + 4, z.o1.y + 4, "o1"), null, "the dragged cluster itself is skipped");
  const set = l.sets.find((s) => s.dept === "sec");
  assert.equal(zoneAt(l, set.x + 2, set.y + set.height - 2), "dept:sec");
  assert.equal(zoneAt(l, z.shared.x + 4, z.shared.y + 4), null, "the lounge is not a department");
  assert.equal(zoneAt(l, 2, 2), null, "empty floor cancels");
});

test("dropping decides the move; demo, no target or the same department never move", () => {
  const l = layoutFloor(model, order, 1400), p = model.zones.find((z) => z.id === "o1");
  assert.equal(dropDecision({ project: p, target: "dept:sec", layout: l, demo: false }), "sec");
  assert.equal(dropDecision({ project: p, target: "dept:sec", layout: l, demo: true }), null);
  assert.equal(dropDecision({ project: p, target: null, layout: l, demo: false }), null);
  assert.equal(dropDecision({ project: p, target: "dept:ops", layout: l, demo: false }), null);
  assert.equal(dropDecision({ project: { ...p, space: null }, target: "dept:sec", layout: l, demo: false }), null);
  assert.equal(dropDecision({ project: model.zones[0], target: "dept:sec", layout: l, demo: false }), null);
});
