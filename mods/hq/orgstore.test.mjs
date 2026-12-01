import { test } from "node:test";
import assert from "node:assert/strict";
import { addDepartment, removeDepartment, moveSpace, slug, emptyStore, reorderDepartments, departmentOrder } from "./orgstore.js";
import { buildOrg, mergeConfig } from "./org.js";

test("adding a department gives it a slug id and ignores blanks, duplicates and built-in names", () => {
  let s = addDepartment(emptyStore(), "  Müşteri İşleri ");
  assert.deepEqual(s.departments.map((d) => [d.id, d.name]), [["musteri-isleri", "Müşteri İşleri"]]);
  assert.equal(addDepartment(s, "müşteri işleri").departments.length, 1);
  assert.equal(addDepartment(s, "   ").departments.length, 1);
  assert.equal(addDepartment(s, "Ops").departments.length, 1);
  for (const name of ["Development", "DEV", "Ops", "OPS", "Shared", "Lounge", "Ortak Alan", "ORTAK ALAN", "Dev!", "dev-", "Dev.", "ortak-alan", " Ops? "]) {
    assert.equal(addDepartment(s, name).departments.length, 1, name);
  }
  const isler = addDepartment(emptyStore(), "İşler");
  assert.equal(addDepartment(isler, "isler").departments.length, 1);
  assert.equal(slug("ops"), "ops-2");
  assert.equal(slug("Tasarım", ["tasarim"]), "tasarim-2");
});

test("moving keeps an override, moving home forgets it, removing a department frees its projects", () => {
  let s = addDepartment(emptyStore(), "Tasarım");
  s = moveSpace(s, "sp1", "tasarim", "development");
  s = moveSpace(s, "sp2", "ops", "development");
  assert.deepEqual(s.assign, { sp1: "tasarim", sp2: "ops" });
  assert.deepEqual(moveSpace(s, "sp2", "development", "development").assign, { sp1: "tasarim" });
  const gone = removeDepartment(s, "tasarim");
  assert.deepEqual(gone.assign, { sp2: "ops" });
  assert.equal(gone.departments.length, 0);
});

test("department order preserves legacy order, reorders built-ins, and appends missing ids", () => {
  const model = { departments: [{ id: "development" }, { id: "ops" }, { id: "design" }] };
  assert.deepEqual(departmentOrder({}, model), ["development", "ops", "design"]);
  assert.deepEqual(departmentOrder({ order: ["ops", "lost"] }, model), ["ops", "development", "design"]);
  const next = reorderDepartments({ order: ["development", "ops", "design"] }, "design", "development");
  assert.deepEqual(next.order, ["design", "development", "ops"]);
  // A legacy store without `order` gets one; departments and assignments are untouched.
  const legacy = { departments: [{ id: "design", name: "Design" }], assign: { sp1: "design" } };
  const moved = reorderDepartments(legacy, "ops", "development");
  assert.deepEqual(moved, { ...legacy, order: ["ops", "development", "design"] });
  // Ids the store does not know (label-made departments) stay in the order.
  assert.deepEqual(reorderDepartments({ order: ["development", "ops", "lab"] }, "lab", "development").order, ["lab", "development", "ops"]);
  assert.deepEqual(reorderDepartments(legacy, "nope", "ops"), legacy);
  assert.deepEqual(departmentOrder(moved, model), ["ops", "development", "design"]);
  assert.deepEqual(removeDepartment(moved, "design").order, ["ops", "development"]);
});

test("a wrong-shaped store or file never throws and yields an empty config", () => {
  for (const bad of [null, 7, "x", { departments: {} }, { departments: [null, 3, {}] }, { assign: [] }, { assign: { a: 1 } }]) {
    assert.deepEqual(mergeConfig(bad, bad), { departments: [], assign: {} });
    assert.doesNotThrow(() => buildOrg({ spaces: [], agents: [], terminals: [], config: bad }));
    assert.deepEqual(removeDepartment(bad, "x"), { departments: [], assign: {} });
  }
});

const space = (id, name, extra = {}) => ({ id, name, folder: "/w/" + name, machine: null, branch: "main", ...extra });
const agent = (address, sp, extra = {}) => ({ address, space: sp.id, space_name: sp.name, tab_name: "1", status: "idle", app: "claude-code", program: { name: "Claude Code", key: "claude" }, ...extra });

test("an assigned project keeps its own room and shows under the chosen department", () => {
  const a = space("sp1", "web-shop"), b = space("sp2", "cargo");
  const config = { departments: [{ id: "tasarim", name: "Tasarım" }], assign: { sp1: "tasarim", sp2: "ops" } };
  const m = buildOrg({ spaces: [a, b], agents: [agent("t1", a), agent("t2", b)], terminals: [], config });
  const zone = (name) => m.zones.find((z) => z.name === name);
  assert.equal(zone("web-shop").kind, "project");
  assert.equal(zone("web-shop").dept, "tasarim");
  assert.equal(zone("cargo").dept, "ops");
  assert.equal(zone("cargo").kind, "project"); // not merged into the Ops room
  assert.deepEqual(m.departments.map((d) => d.id), ["development", "ops", "tasarim"]);
});

test("an assignment to an unknown department is ignored, and an org.dept label beats an assignment", () => {
  const a = space("sp1", "web-shop");
  const lost = buildOrg({ spaces: [a], agents: [agent("t1", a)], terminals: [], config: { assign: { sp1: "yok" } } });
  assert.equal(lost.zones.find((z) => z.name === "web-shop").dept, "development");
  const labelled = buildOrg({ spaces: [a], agents: [agent("t1", a)], terminals: [{ address: "t1", labels: { "org.dept": "ops" } }], config: { assign: { sp1: "development" } } });
  assert.ok(labelled.zones.find((z) => z.id === "dept:ops").seats.some((s) => s.agent?.address === "t1"));
});

test("a space with no agent still gets a room, with open desks to start at", () => {
  const a = space("sp1", "bos-proje");
  const m = buildOrg({ spaces: [a], agents: [], terminals: [] });
  const z = m.zones.find((x) => x.name === "bos-proje");
  assert.equal(z.space, "sp1");
  assert.deepEqual(z.seats.map((s) => [s.role, s.agent]), [["Frontend", null], ["Backend", null], ["Docs", null], ["more", null]]);
  assert.deepEqual(z.seats.at(-1).suggest, ["Test", "DevOps", "review"]);
});

test("an added department with nothing in it is still listed", () => {
  const m = buildOrg({ spaces: [], agents: [], terminals: [], config: { departments: [{ id: "tasarim", name: "Tasarım", color: "#fff" }] } });
  assert.deepEqual(m.departments.at(-1), { id: "tasarim", name: "Tasarım", color: "#fff", builtin: false });
  const room = buildOrg({ spaces: [space("sp", "Tasarım")], agents: [], terminals: [], config: { departments: [{ id: "tasarim", name: "Tasarım" }], assign: { sp: "tasarim" } } })
    .zones.find((z) => z.id === "dept:tasarim");
  assert.deepEqual(room.seats, [], "an empty department room offers no desk until someone works there");
});

test("a dropped project moves by its space assignment; agents placed by hand keep their place", () => {
  const spaces = [space("sk", "kenet"), space("so", "other")];
  const agents = [{ address: "a1", space: "sk", space_name: "kenet", app: "claude-code", status: "idle" }, { address: "a2", space: "sk", space_name: "kenet", app: "codex", status: "idle" }];
  const store = moveSpace(emptyStore(), "sk", "ops", "development");
  const zoneOf = (m, addr) => m.zones.find((z) => z.seats.some((s) => s.agent?.address === addr && !s.stand));
  for (const labels of [
    { a1: { "org.dept": "development" }, a2: { "org.dept": "development" } },
    { a1: { "org.dept": "development", "org.project": "kenet" }, a2: {} },
    { a1: { "org.dept": "shared" }, a2: {} },
    { a1: { "org.dept": "development", "org.project": "other" }, a2: {} },
  ]) {
    const terminals = agents.map((a) => ({ address: a.address, labels: labels[a.address] }));
    const m = buildOrg({ spaces, agents, terminals, config: store });
    assert.equal(m.zones.find((z) => z.id === "project:kenet").dept, "ops", JSON.stringify(labels));
    if (labels.a1["org.dept"] === "shared") assert.equal(zoneOf(m, "a1").id, "shared", "a hand-placed agent stays in the lounge");
    if (labels.a1["org.project"] === "other") assert.equal(zoneOf(m, "a1").id, "project:other", "…or in the other project");
  }
});

test("two spaces with the same name in different folders get a card each; a project label picks the first", () => {
  const spaces = [space("s1", "web", { folder: "/a/web" }), space("s2", "web", { folder: "/b/web" }), space("s3", "api")];
  const agents = [{ address: "a1", space: "s1", space_name: "web", app: "claude-code", status: "idle" }, { address: "a2", space: "s2", space_name: "web", app: "claude-code", status: "idle" }, { address: "a3", space: "s3", space_name: "api", app: "codex", status: "idle" }];
  const terminals = [{ address: "a1", labels: {} }, { address: "a2", labels: {} }, { address: "a3", labels: { "org.project": "web" } }];
  const m = buildOrg({ spaces, agents, terminals, config: moveSpace(emptyStore(), "s2", "ops", "development") });
  const webs = m.zones.filter((z) => z.kind === "project" && z.name === "web");
  assert.deepEqual(webs.map((z) => z.space).sort(), ["s1", "s2"]);
  const of = (addr) => m.zones.find((z) => z.seats.some((x) => x.agent?.address === addr && !x.stand));
  assert.notEqual(of("a1").id, of("a2").id);
  assert.equal(of("a2").dept, "ops", "moving one web does not move the other");
  assert.equal(of("a1").dept, "development");
  assert.equal(of("a3").id, of("a1").id, "org.project=web resolves to the first web");
  assert.ok(m.zones.some((z) => z.id === "project:api"), "unique names keep their plain id");
});
