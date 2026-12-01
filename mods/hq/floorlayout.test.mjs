import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { layoutFloor, zoneAt, dropDecision, cardSize, decorSet, MARGIN, WING_MIN, MEETING_H } from "./floorlayout.js";
import { themeOf, ITEM_SIZE, THEMES, OFFICE, LOUNGE } from "./floorthemes.js";

const dept = (id, n = 2, name = id) => ({ id: `dept:${id}`, kind: "dept", dept: id, name, seats: Array(n).fill({}), racks: [] });
const project = (id, d, n = 2) => ({ id, kind: "project", dept: d, space: `s-${id}`, seats: Array(n).fill({}), racks: [] });
const model = { zones: [
  dept("development", 2, "Development"), dept("ops", 1, "Ops"), dept("sec", 1, "Cyber Security"), dept("design", 0, "Tasarım"), dept("sales", 1, "Satış"),
  ...[2, 6, 1, 3].map((n, i) => project(`d${i}`, "development", n)),
  project("o1", "ops"), project("s1", "sec", 3), project("t1", "design"), project("orphan", "gone"),
  { id: "shared", kind: "shared", dept: "shared", seats: [{}, {}] }, { id: "meeting", kind: "shared", dept: "shared", seats: [] },
] };
const order = ["development", "ops", "sec", "design", "sales"];
const byId = (l) => Object.fromEntries(l.zones.map((z) => [z.id, z]));
const col = (l, id) => l.columns.find((c) => c.dept === id);
const noOverlap = (l) => {
  const all = [...l.zones.map((z) => ({ ...z, what: z.id })), ...l.decorations.map((d, i) => ({ ...d, what: `${d.kind}#${i}` }))];
  for (let i = 0; i < all.length; i++) for (let j = i + 1; j < all.length; j++) {
    const a = all[i], b = all[j];
    if (a.what.startsWith?.("dept:") || b.what.startsWith?.("dept:") || a.what === "shared" || b.what === "shared") {
      // Decor lives inside its own room card / the lounge strip; it must not leave it.
      const [card, d] = a.kind === "dept" || a.what === "shared" ? [a, b] : [b, a];
      if (d.kind && ITEM_SIZE[d.kind] && (d.dept === card.dept)) {
        assert.ok(d.x >= card.x && d.x + d.width <= card.x + card.width && d.y >= card.y && d.y + d.height <= card.y + card.height, `${d.what} leaves ${card.what}`);
        continue;
      }
    }
    assert.ok(a.x + a.width <= b.x || b.x + b.width <= a.x || a.y + a.height <= b.y || b.y + b.height <= a.y, `${a.what} overlaps ${b.what}`);
  }
  for (const z of all) assert.ok(z.x >= 0 && z.x + z.width <= l.width && z.y >= 0 && z.y + z.height <= l.height, `${z.what} leaves the floor`);
};

test("columns: the first department in the middle, then left / right alternation in sidebar order", () => {
  const l = layoutFloor(model, order, 1800);
  const xs = order.map((id) => col(l, id).x);
  assert.equal(l.columns.length, 5);
  assert.ok(xs[1] < xs[0] && xs[2] > xs[0], "2nd left of the centre, 3rd right");
  assert.ok(xs[3] < xs[1] && xs[4] > xs[2], "4th further left, 5th further right");
  for (const id of order) assert.equal(col(l, id).y, col(l, "development").y, "one row");
  const r = layoutFloor(model, ["ops", "development", "sec"], 1800);
  assert.ok(col(r, "ops").x > col(r, "development").x && col(r, "ops").x < col(r, "sec").x, "reordering changes the middle");
  noOverlap(l);
});

test("widths: the centre is about twice a wing; columns fill the floor width", () => {
  for (const w of [1000, 1600, 1800, 2400]) {
    const l = layoutFloor(model, order, w), row = l.columns.filter((c) => c.y === col(l, "development").y);
    const wings = row.filter((c) => c.dept !== "development");
    for (const c of wings) assert.ok(Math.abs(col(l, "development").width - 2 * c.width) <= 2, `centre ≈ 2× wing at ${w}`);
    const right = Math.max(...row.map((c) => c.x + c.width));
    assert.ok(right <= w - MARGIN && right >= w - MARGIN - 2, `row fills the width at ${w}`);
    for (const c of wings) assert.ok(c.width >= WING_MIN, "wings never below their minimum");
  }
});

test("narrow windows wrap columns into rows, centre first; very narrow is one column", () => {
  const l = layoutFloor(model, order, 900), dev = col(l, "development");
  assert.equal(l.columns.filter((c) => c.y === dev.y).length, 2, "900 px: centre + one wing in the first row");
  for (const id of ["sec", "design", "sales"]) assert.ok(col(l, id).y > dev.y + dev.height, `${id} wraps below`);
  noOverlap(l);
  // A lone department in the last row keeps the wing width of the row above, centred under the floor.
  const twelve = { zones: [dept("development", 2), ...Array.from({ length: 11 }, (_, i) => dept(`w${i}`, 1))] };
  const ids = twelve.zones.map((z) => z.dept), l12 = layoutFloor(twelve, ids, 1100);
  const rows = [...new Set(l12.columns.map((c) => c.y))].map((y) => l12.columns.filter((c) => c.y === y));
  const last = rows.at(-1), wingW = rows.at(-2)[0].width;
  assert.ok(rows.length > 2 && last.length < rows.at(-2).length, "the 12-department floor ends with a short row");
  for (const c of last) assert.equal(c.width, wingW, "no stretching in the last row");
  const span = [Math.min(...last.map((c) => c.x)), Math.max(...last.map((c) => c.x + c.width))];
  assert.ok(Math.abs((span[0] + span[1]) / 2 - 550) <= 1, "centred");
  noOverlap(l12);
  const one = layoutFloor(model, order, 420);
  assert.deepEqual(one.columns.map((c) => c.dept), order, "one column in sidebar order, centre first");
  for (const c of one.columns) assert.equal(c.width, 420 - 2 * MARGIN);
  noOverlap(one);
  for (const w of [320, 600, 760, 1200, 1800]) noOverlap(layoutFloor(model, order, w));
});

test("a column is its room card, then its project cards; the centre may hold two per row", () => {
  const l = layoutFloor(model, order, 1800), z = byId(l);
  for (const [p, d] of [["d0", "development"], ["o1", "ops"], ["s1", "sec"], ["t1", "design"], ["orphan", "development"]]) {
    const c = col(l, d);
    assert.ok(z[p].x >= c.x && z[p].x + z[p].width <= c.x + c.width && z[p].y > z[`dept:${d}`].y + z[`dept:${d}`].height, `${p} under ${d}`);
  }
  assert.equal(z.d0.y, z.d1.y, "two per row in the centre");
  assert.ok(z.d0.x < z.d1.x);
  assert.equal(z.o1.width, col(l, "ops").width, "one per row in a wing");
});

test("meeting strip on top, lounge strip at the bottom, both thin and full width", () => {
  for (const w of [420, 1000, 1800]) {
    const l = layoutFloor(model, order, w), z = byId(l);
    assert.equal(z.meeting.y, MARGIN);
    assert.equal(z.meeting.height, MEETING_H);
    assert.equal(z.meeting.width, w - 2 * MARGIN);
    assert.equal(z.shared.y + z.shared.height, l.height - MARGIN);
    assert.equal(z.shared.width, w - 2 * MARGIN);
    if (w >= 1000) assert.ok(z.shared.height <= 160, "the lounge is a strip");
    for (const c of l.columns) assert.ok(c.y > z.meeting.y + z.meeting.height && c.y + c.height < z.shared.y);
    assert.deepEqual(l.decorations.filter((d) => d.dept === "shared").map((d) => d.kind).sort(), ["coffee", "coffeetable", "cooler", "couch"]);
  }
});

test("each room card holds its theme's decor; layout is deterministic after recompute", () => {
  const l = layoutFloor(model, order, 1600);
  for (const id of order) {
    const kinds = l.decorations.filter((d) => d.dept === id).map((d) => d.kind);
    assert.deepEqual(kinds, themeOf({ id, name: model.zones.find((z) => z.dept === id && z.kind === "dept").name }).items, id);
  }
  const a = structuredClone(l);
  layoutFloor(model, order, 900);
  assert.deepEqual(layoutFloor(model, order, 1600), a);
});

test("card and decor sizes", () => {
  assert.equal(cardSize({ seats: [{}, {}] }, 300).perRow, 2);
  assert.ok(cardSize({ seats: Array(3).fill({}) }, 280).height > cardSize({ seats: [{}] }, 280).height);
  assert.ok(cardSize({ seats: [] }, 280).height > 0, "an empty card still has room for its line");
  const set = decorSet(THEMES.find((t) => t.id === "security").items, 200);
  for (const it of set.items) assert.ok(it.x + it.width <= 200 && it.y + it.height <= set.height);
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

test("drop hit test: anywhere in a department's column (room card or project cards), never the strips or gaps", () => {
  const l = layoutFloor(model, order, 1600), z = byId(l);
  assert.equal(zoneAt(l, z["dept:ops"].x + 4, z["dept:ops"].y + 4), "dept:ops");
  assert.equal(zoneAt(l, z.o1.x + 4, z.o1.y + 4), "dept:ops");
  assert.equal(zoneAt(l, z.d1.x + 4, z.d1.y + 4), "dept:development");
  assert.equal(zoneAt(l, z.meeting.x + 4, z.meeting.y + 4), null);
  assert.equal(zoneAt(l, z.shared.x + 4, z.shared.y + 4), null);
  const ops = col(l, "ops");
  assert.equal(zoneAt(l, ops.x + ops.width + 5, ops.y + 10), null, "the gap between columns");
});

test("dropping decides the move; demo, no target or the same department never move", () => {
  const l = layoutFloor(model, order, 1400), p = model.zones.find((z) => z.id === "o1");
  assert.deepEqual(dropDecision({ project: p, target: "dept:sec", layout: l, demo: false }), { kind: "move", dept: "sec" });
  assert.equal(dropDecision({ project: p, target: "dept:sec", layout: l, demo: true }), null);
  assert.equal(dropDecision({ project: p, target: null, layout: l, demo: false }), null);
  assert.equal(dropDecision({ project: p, target: "dept:ops", layout: l, demo: false }), null);
  assert.equal(dropDecision({ project: { ...p, space: null }, target: "dept:sec", layout: l, demo: false }), null);
  assert.equal(dropDecision({ project: model.zones[0], target: "dept:sec", layout: l, demo: false }), null);
});

test("dropping on another card of the same department reorders: before or after by the half of that card", () => {
  const drop = (l, from, to, fx, fy) => {
    const r = byId(l)[to], x = r.x + r.width * fx, y = r.y + r.height * fy;
    return dropDecision({ project: model.zones.find((z) => z.id === from), target: zoneAt(l, x, y), layout: l, demo: false, x, y });
  };
  const wide = layoutFloor(model, order, 1400), z = byId(wide);
  assert.ok(z.d1.y === z.d0.y && z.d1.width < col(wide, "development").width, "cards share a row here");
  assert.deepEqual([drop(wide, "d0", "d1", 0.3, 0.9)?.kind, drop(wide, "d0", "d1", 0.3, 0.9)?.to, drop(wide, "d0", "d1", 0.3, 0.9)?.place], ["reorder", "s-d1", "before"], "left half, even low");
  assert.equal(drop(wide, "d0", "d1", 0.7, 0.1)?.place, "after", "right half, even high");
  assert.equal(drop(wide, "d0", "d0", 0.7, 0.5), null, "onto itself");
  assert.equal(drop(wide, "d0", "dept:development", 0.5, 0.5), null, "its own room card");
  assert.equal(drop(wide, "d0", "d1", 0.5, 0.5, true)?.rect.id, "d1");
  assert.equal(dropDecision({ project: model.zones.find((z) => z.id === "d0"), target: "dept:development", layout: wide, demo: true, x: z.d1.x + 2, y: z.d1.y + 2 }), null, "demo");
  const narrow = layoutFloor(model, order, 400), n = byId(narrow);
  assert.ok(n.d1.width === col(narrow, "development").width, "one card per row here");
  assert.equal(drop(narrow, "d0", "d1", 0.9, 0.3)?.place, "before", "upper half, even far right");
  assert.equal(drop(narrow, "d0", "d1", 0.1, 0.7)?.place, "after", "lower half, even far left");
  assert.deepEqual(drop(narrow, "d0", "o1", 0.5, 0.5), { kind: "move", dept: "ops" }, "another department's card still moves");
});

test("project desks sit 4 in a row when the card is wide, else 2 + 2 (never 3 + 1)", () => {
  const project = { kind: "project", seats: [{}, {}, {}, {}] };
  assert.equal(cardSize(project, 520).perRow, 4);
  assert.equal(cardSize(project, 420).perRow, 2); // room for 3: still 2 + 2
  assert.equal(cardSize(project, 300).perRow, 2);
  assert.equal(cardSize(project, 150).perRow, 1);
  // Room cards keep the natural count.
  assert.equal(cardSize({ kind: "dept", seats: [{}, {}, {}, {}] }, 420).perRow, 3);
});
