import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { buildOrg } from "./org.js";

const src = fs.readFileSync(new URL("./agentmenu.js", import.meta.url), "utf8");
const start = src.indexOf("// <pure>");
const end = src.indexOf("// </pure>");
assert.ok(start >= 0 && end > start, "pure helpers markers missing in agentmenu.js");
const pure = src.slice(start + "// <pure>".length, end);
const tmp = path.join(os.tmpdir(), `hq-agentmenu-pure-${process.pid}.mjs`);
fs.writeFileSync(tmp, pure);
const { moveLabels, moveMenuRows, hcFailMessage, movePlan, moveMenuHeight, roleLabel, roleValue } = await import(pathToFileURL(tmp).href);
try { fs.unlinkSync(tmp); } catch {}

/** Turn moveLabels argv fragments into a labels object (empty value = absent). */
function labelsFromMove(kind, target) {
  const labels = {};
  for (const frag of moveLabels(kind, target)) {
    const i = frag.indexOf("=");
    const k = frag.slice(0, i);
    const v = frag.slice(i + 1);
    if (v === "") delete labels[k];
    else labels[k] = v;
  }
  return labels;
}

const space = (id, name, extra = {}) => ({
  id, name, named: true, folder: `/tmp/${name}`, machine: extra.machine ?? null,
  branch: null, active: false, status: null, tabs: [],
});
const agent = (address, spaceId, spaceName) => ({
  address, pane: `p-${address}`, space: spaceId, space_name: spaceName,
  tab: "t", tab_index: 0, tab_name: "Claude Code", status: "working", app: "claude-code",
  program: { key: "claude-code", name: "Claude Code", shell: false, agent: true },
  title: address, pane_name: null,
});
const term = (address, labels = {}) => ({ address, labels, parent: null, state: "live" });
const where = (o, a) => o.zones.filter((z) => z.seats.some((s) => s.agent?.address === a && !s.stand)).map((z) => z.id);

test("project writes dept + project", () => {
  assert.deepEqual(moveLabels("project", { dept: "development", project: "web-shop" }), [
    "org.dept=development",
    "org.project=web-shop",
  ]);
  assert.deepEqual(moveLabels("project", { dept: "tasarim", project: "poster" }), [
    "org.dept=tasarim",
    "org.project=poster",
  ]);
});

test("dept room clears project; shared and reset clear both", () => {
  assert.deepEqual(moveLabels("dept", { dept: "ops" }), ["org.dept=ops", "org.project="]);
  assert.deepEqual(moveLabels("shared"), ["org.dept=shared", "org.project="]);
  assert.deepEqual(moveLabels("reset"), ["org.dept=", "org.project="]);
});

test("blank targets yield no labels", () => {
  assert.deepEqual(moveLabels("dept", { dept: "  " }), []);
  assert.deepEqual(moveLabels("project", { dept: "development", project: "" }), []);
  assert.deepEqual(moveLabels("nope"), []);
});

test("moveMenuRows always includes empty dept room", () => {
  const rows = moveMenuRows(
    [{ id: "tasarim", name: "Tasarım" }, { id: "ops", name: "Ops" }],
    [{ id: "project:alpha", name: "alpha", kind: "project", dept: "ops" }],
    "dept:ops",
  );
  assert.deepEqual(rows.map((r) => r.id), [
    "agent-move-dept-tasarim",
    "agent-move-dept-ops",
    "agent-move-project:alpha",
  ]);
  assert.equal(rows[0].kind, "dept");
  assert.deepEqual(rows[0].target, { dept: "tasarim" });
  assert.equal(rows[1].mark, true);
  assert.deepEqual(rows[2].target, { dept: "ops", project: "alpha" });
});

test("hcFailMessage treats nonzero/missing code as error", () => {
  assert.equal(hcFailMessage({ code: 0 }), null);
  assert.equal(hcFailMessage({ code: 1, stderr: "nope" }), "nope");
  assert.equal(hcFailMessage({ code: 2 }), "hc label failed");
  assert.equal(hcFailMessage(null), "hc label failed");
  assert.equal(hcFailMessage({}), "hc label failed");
});

test("agent menu height follows row count and stays within popup limits", () => {
  assert.equal(moveMenuHeight(1, 1), 240);
  assert.equal(moveMenuHeight(10, 3), 462);
  assert.equal(moveMenuHeight(100, 20), 620);
});

test("moveLabels → buildOrg seats: project, dept rooms, ops project, shared, reset", () => {
  const spaces = [
    space("s1", "web-shop"),
    space("s2", "alpha"),
    space("sd", "Development"),
  ];
  const config = {
    departments: [{ id: "tasarim", name: "Tasarım" }],
    assign: { s2: "ops" },
  };
  const baseAgent = agent("a1", "s1", "web-shop");

  const project = buildOrg({
    spaces, agents: [baseAgent], config,
    terminals: [term("a1", labelsFromMove("project", { dept: "development", project: "web-shop" }))],
  });
  assert.deepEqual(where(project, "a1"), ["project:web-shop"]);

  const devRoom = buildOrg({
    spaces, agents: [baseAgent], config,
    terminals: [term("a1", labelsFromMove("dept", { dept: "development" }))],
  });
  assert.deepEqual(where(devRoom, "a1"), ["dept:development"]);

  const opsRoom = buildOrg({
    spaces, agents: [baseAgent], config,
    terminals: [term("a1", labelsFromMove("dept", { dept: "ops" }))],
  });
  assert.deepEqual(where(opsRoom, "a1"), ["dept:ops"]);

  const customRoom = buildOrg({
    spaces, agents: [baseAgent], config,
    terminals: [term("a1", labelsFromMove("dept", { dept: "tasarim" }))],
  });
  assert.deepEqual(where(customRoom, "a1"), ["dept:tasarim"]);

  const opsProject = buildOrg({
    spaces, agents: [baseAgent, agent("a2", "s2", "alpha")], config,
    terminals: [
      term("a1", labelsFromMove("project", { dept: "ops", project: "alpha" })),
      term("a2"),
    ],
  });
  assert.deepEqual(where(opsProject, "a1"), ["project:alpha"]);
  assert.equal(opsProject.zones.find((z) => z.id === "project:alpha").dept, "ops");

  const shared = buildOrg({
    spaces, agents: [baseAgent], config,
    terminals: [term("a1", labelsFromMove("shared"))],
  });
  assert.deepEqual(where(shared, "a1"), ["shared"]);

  const reset = buildOrg({
    spaces, agents: [baseAgent], config,
    terminals: [term("a1", labelsFromMove("reset"))],
  });
  // reset clears labels → web-shop project under development
  assert.deepEqual(where(reset, "a1"), ["project:web-shop"]);
  assert.deepEqual(labelsFromMove("reset"), {});
});

test("movePlan: local space moves the tab, custom dept without room opens one, else labels", () => {
  const model = {
    zones: [
      { id: "project:alpha", kind: "project", name: "alpha", space: "s1" },
      { id: "project:uzak", kind: "project", name: "uzak", space: "pi/s9" },
      { id: "project:etiket", kind: "project", name: "etiket", space: null },
      { id: "dept:ops", kind: "dept", name: "Ops", space: "s2" },
      { id: "dept:development", kind: "dept", name: "Development", space: null },
    ],
    departments: [
      { id: "development", name: "Development", builtin: true },
      { id: "ops", name: "Ops", builtin: true },
      { id: "siber", name: "Siber Güvenlik", builtin: false },
    ],
  };
  assert.deepEqual(movePlan(model, "t1", "project", { dept: "development", project: "alpha" }), { physical: true, spaceId: "s1", openDept: null });
  assert.deepEqual(movePlan(model, "t1", "dept", { dept: "ops" }), { physical: true, spaceId: "s2", openDept: null });
  assert.deepEqual(movePlan(model, "t1", "dept", { dept: "siber" }),
    { physical: true, spaceId: null, openDept: { id: "siber", name: "Siber Güvenlik", builtin: false } });
  // Built-in room without a space, a label-born project, a remote space, a remote terminal, the lounge: labels only.
  for (const [term, kind, target] of [
    ["t1", "dept", { dept: "development" }],
    ["t1", "project", { dept: "development", project: "etiket" }],
    ["t1", "project", { dept: "development", project: "uzak" }],
    ["pi/t1", "project", { dept: "development", project: "alpha" }],
    ["t1", "shared", {}],
  ]) {
    assert.deepEqual(movePlan(model, term, kind, target), { physical: false, spaceId: null, openDept: null }, `${term} ${kind} ${JSON.stringify(target)}`);
  }
});

test("pane roles use translated labels and write stable org.role codes", () => {
  const tr = (key) => ({ "org.role.generalLead": "Genel şef", "org.role.break": "Mola", "org.role.lead": "Şef", "pane.roleLead": "Şef", "pane.roleReview": "İnceleme" })[key] ?? key;
  assert.equal(roleLabel("generalLead", tr), "Genel şef");
  assert.equal(roleLabel("break", tr), "Mola");
  assert.equal(roleValue("Şef", tr), "lead");
  assert.equal(roleValue("İnceleme", tr), "review");
});
