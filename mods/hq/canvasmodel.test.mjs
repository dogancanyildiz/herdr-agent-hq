import { test } from "node:test";
import assert from "node:assert/strict";
import { buildOrg } from "./org.js";
import { canvasModel } from "./canvasmodel.js";

const program = (name = "Claude Code", key = "claude-code", agent = true) => ({ key, name, agent, shell: !agent });
const space = (id, name, machine = null, ...tabs) => ({ id, name, machine, folder: `/w/${name}`, tabs: tabs.map((t) => ({ id: t, name: t })) });
const agent = (address, s, tab_name = "", extra = {}) => ({ address, space: s.id, space_name: s.name, tab: s.tabs[0]?.id ?? null, tab_name, pane_name: null, status: "working", since: 5, app: "claude-code", program: program(), ...extra });
const pane = (terminal, tab, extra = {}) => ({ pane: `p-${terminal}`, terminal, tab, title: "", name: null, status: null, program: program("zsh", "shell", false), ...extra });
const build = (src) => { const s = { spaces: [], agents: [], terminals: [], panes: [], ...src }; return canvasModel(buildOrg(s), s); };
const frameOf = (m, address) => m.frames.find((f) => f.cards.some((c) => c.address === address));
const cardOf = (m, address) => frameOf(m, address)?.cards.find((c) => c.address === address);

test("a finished agent is one card, in its own project", () => {
  const web = space("s1", "web", null, "tab1");
  const m = build({ spaces: [web], agents: [agent("t1", web, "Backend", { status: "done" })], panes: [pane("t1", "tab1", { status: "done" })] });
  assert.equal(m.frames.flatMap((f) => f.cards).length, 1);
  assert.equal(frameOf(m, "t1").id, "project:web");
  assert.ok(!m.frames.some((f) => f.id === "shared"), "the lounge is not drawn for a copy");
});

test("an empty local project has a frame, an empty remote one does not", () => {
  const m = build({ spaces: [space("s1", "web"), space("s2", "far", "vps")] });
  assert.deepEqual(m.frames.map((f) => [f.id, f.canHire]), [["project:web", true]]);
});

test("a remote space's agents share a frame that offers no new agent", () => {
  const far = space("s2", "far", "vps", "tab2"), m = build({ spaces: [far], agents: [agent("vps/t1", far, "Backend")], panes: [pane("vps/t1", "tab2"), pane("vps/t2", "tab2")] });
  assert.equal(frameOf(m, "vps/t1").canHire, false);
  assert.equal(frameOf(m, "vps/t2").id, frameOf(m, "vps/t1").id, "a plain terminal goes where its space's agents went");
  assert.equal(m.frames.length, 1);
});

test("plain terminals and helpers get cards; mod panes do not", () => {
  const web = space("s1", "web", null, "tab1", "tab2");
  const m = build({
    spaces: [web], agents: [agent("t1", web, "Backend"), agent("t2", web, "")], terminals: [{ address: "t2", parent: "t1", labels: {} }],
    panes: [pane("t1", "tab1"), pane("t2", "tab2"), pane("t3", "tab2"), { pane: "x", terminal: null, mod: "files", tab: "tab1", title: "" }],
  });
  assert.deepEqual(frameOf(m, "t1").cards.map((c) => c.address), ["t1", "t2", "t3"]);
  assert.equal(cardOf(m, "t3").agent, false);
  assert.equal(cardOf(m, "t3").status, null);
});

test("a card without a role is called by its tab, else by its program", () => {
  const web = space("s1", "web", null, "tab1");
  const m = build({ spaces: [web], agents: [agent("t0", web, "Lead"), agent("t1", web, "payments fix"), agent("t2", web, "")], panes: [] });
  assert.deepEqual([cardOf(m, "t1").role, cardOf(m, "t1").name], [null, "payments fix"]);
  assert.deepEqual([cardOf(m, "t2").role, cardOf(m, "t2").name], [null, "Claude Code"]);
  assert.equal(cardOf(m, "t0").role, "lead");
});

test("an agent labelled into another project is drawn there; a label-only project cannot open agents", () => {
  const web = space("s1", "web", null, "tab1");
  const m = build({ spaces: [web], agents: [agent("t1", web, "Backend")], terminals: [{ address: "t1", labels: { "org.project": "idea" } }], panes: [pane("t1", "tab1")] });
  assert.equal(frameOf(m, "t1").id, "project:idea");
  assert.equal(frameOf(m, "t1").canHire, false);
});

test("lines join only cards that exist", () => {
  const web = space("s1", "web", null, "tab1"), at = String(Date.now() - 1000);
  const m = build({ spaces: [web], agents: [agent("t1", web), agent("t2", web)], terminals: [{ address: "t1", labels: {} }, { address: "t2", labels: { "hq.msg.from": "t1", "hq.msg.at": at } }], panes: [] });
  assert.deepEqual(m.links.map((l) => [l.from, l.to]), [["t1", "t2"]]);
});
