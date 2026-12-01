import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { buildOrg, bindOrg, org, orgSources, MESSAGE_TTL_MS, SERIES } from "./org.js";

const space = (id, name, extra = {}) => ({
  id, name, named: true, folder: extra.folder ?? `/tmp/${name}`, machine: extra.machine ?? null,
  branch: extra.branch ?? null, active: false, status: null, tabs: [],
});

const agent = (address, spaceId, spaceName, status, extra = {}) => ({
  address, pane: `p-${address}`, space: spaceId, space_name: spaceName,
  tab: `t-${address}`, tab_index: 0, tab_name: extra.tab_name ?? "Claude Code",
  status, app: extra.app ?? "claude-code",
  program: { key: extra.app ?? "claude-code", name: extra.program_name ?? "Claude Code", icon: null, tint: true, tile: null, color: null, shell: false, agent: true },
  title: extra.title ?? address, pane_name: extra.pane_name ?? null, seq: 1, pinned: false, focused: false,
});

const term = (address, labels = {}, extra = {}) => ({
  address, labels, parent: extra.parent ?? null, state: extra.state ?? "live",
});

describe("buildOrg", () => {
  it("assigns custom department colours in input order", () => {
    const departments = buildOrg({ spaces: [space("1", "One"), space("2", "Two"), space("3", "Three")], config: { departments: [{ id: "one", match: { space: "One" } }, { id: "two", match: { space: "Two" } }, { id: "three", match: { space: "Three" } }] } }).departments;
    assert.deepEqual(departments.filter((d) => ["one", "two", "three"].includes(d.id)).map((d) => d.color), ["#ff8f40", "#d2a6ff", "#95e6cb"]);
  });
  it("links: fresh, between modeled top-level agents, never to self, active while the receiver works", () => {
    const agents = [agent("a", "s1", "one", "idle"), agent("b", "s2", "two", "working"), agent("c", "s1", "one", "idle")];
    const now = 1_000_000_000;
    const msg = (from, at) => ({ "hq.msg.from": from, "hq.msg.at": String(at) });
    const run = (terminals, list = agents, at = now) => buildOrg({ spaces: [space("s1", "one"), space("s2", "two")], agents: list, terminals, now: at }).links;
    assert.deepEqual(run([term("a"), term("b", msg("a", now - 20)), term("c")]), [{ from: "a", to: "b", at: now - 20, active: true }]);
    // Receiver idle: shown, not active.
    assert.deepEqual(run([term("a", msg("b", now - 5)), term("b"), term("c")]), [{ from: "b", to: "a", at: now - 5, active: false }]);
    // `now` decides the window, not the clock.
    assert.equal(run([term("a"), term("b", msg("a", now - 20))], agents, now + MESSAGE_TTL_MS).length, 0);
    assert.equal(run([term("a"), term("b", msg("a", now - MESSAGE_TTL_MS - 1))]).length, 0);
    assert.equal(run([term("a"), term("b", msg("a", now + 60_000))]).length, 0, "future time");
    assert.equal(run([term("a"), term("b", msg("a", "soon"))]).length, 0, "bad time");
    assert.equal(run([term("a", msg("a", now))]).length, 0, "self");
    assert.equal(run([term("b", msg("gone", now))]).length, 0, "sender closed");
    assert.equal(run([term("a"), term("b", msg("a", now))], [agents[0]]).length, 0, "receiver closed");
    // A sub-agent (has a parent) neither sends nor receives a floor link.
    assert.equal(run([term("a"), term("c", {}, { parent: "a" }), term("b", msg("c", now))]).length, 0, "sub-agent sender");
    assert.equal(run([term("a"), term("c", msg("a", now), { parent: "b" })]).length, 0, "sub-agent receiver");
  });

  it("keeps legacy Turkish role labels mapped to stable role codes", () => {
    const spaces = [space("s-dev", "Development")];
    const agents = [agent("a1", "s-dev", "Development", "working"), agent("a2", "s-dev", "Development", "working")];
    const terminals = [term("a1", { "org.role": "Şef" }), term("a2", { "org.role": "İnceleme" })];
    const { zones } = buildOrg({ spaces, agents, terminals });
    const roles = zones.find((z) => z.id === "dept:development").seats.map((seat) => seat.role);
    assert.ok(roles.includes("lead"));
    assert.ok(roles.includes("review"));
  });

  it("label assignment overrides unlabeled inference", () => {
    const spaces = [space("s-ops", "Ops")];
    const agents = [agent("a1", "s-ops", "Ops", "working", { tab_name: "Claude Code" })];
    const terminals = [term("a1", { "org.dept": "development", "org.project": "labeled-proj", "org.role": "Frontend" })];
    const { zones } = buildOrg({ spaces, agents, terminals });
    const proj = zones.find((z) => z.id === "project:labeled-proj");
    assert.ok(proj, "labeled project zone exists");
    assert.equal(proj.dept, "development");
    assert.equal(proj.seats[0].role, "Frontend");
    assert.equal(proj.seats[0].agent.address, "a1");
    const ops = zones.find((z) => z.id === "dept:ops");
    assert.ok(!ops?.seats.some((s) => s.agent?.address === "a1"), "not seated in Ops");
  });

  it('"Ops" named space and remote machine go to Ops', () => {
    const spaces = [
      space("s-ops", "Ops"),
      space("s-remote", "web", { machine: "build-01" }),
    ];
    const agents = [
      agent("a-ops", "s-ops", "Ops", "idle"),
      agent("a-rem", "s-remote", "web", "idle", { app: "codex", program_name: "Codex" }),
    ];
    const terminals = [term("a-ops"), term("a-rem")];
    const { zones } = buildOrg({ spaces, agents, terminals });
    const ops = zones.find((z) => z.id === "dept:ops");
    assert.ok(ops);
    const addrs = ops.seats.filter((s) => s.agent).map((s) => s.agent.address).sort();
    assert.deepEqual(addrs, ["a-ops", "a-rem"]);
    assert.ok(ops.racks.some((r) => r.name === "thisComputer"));
    assert.ok(ops.racks.some((r) => r.name === "build-01"));
    assert.equal(ops.racks.length, 2);
  });

  it("lead selection: org.role=lead wins, else first Claude", () => {
    const spaces = [space("s1", "stack")];
    const agents = [
      agent("a-cursor", "s1", "stack", "working", { app: "cursor", program_name: "Cursor", tab_name: "Frontend" }),
      agent("a-claude", "s1", "stack", "working", { app: "claude-code", tab_name: "Backend" }),
    ];
    const terminals = [term("a-cursor"), term("a-claude")];
    const inferred = buildOrg({ spaces, agents, terminals });
    const z = inferred.zones.find((x) => x.id === "project:stack");
    const lead = z.seats.find((s) => s.lead);
    assert.equal(lead.agent.address, "a-claude");

    const terminals2 = [
      term("a-cursor", { "org.role": "lead" }),
      term("a-claude", { "org.role": "Backend" }),
    ];
    const labeled = buildOrg({ spaces, agents, terminals: terminals2 });
    const z2 = labeled.zones.find((x) => x.id === "project:stack");
    assert.equal(z2.seats.find((s) => s.lead).agent.address, "a-cursor");
    assert.equal(z2.seats.find((s) => s.agent?.address === "a-claude").lead, false);
  });

  it("normalizes role labels (case / alias) and treats Lead as lead", () => {
    const spaces = [space("s1", "web-shop")];
    const agents = [
      agent("a-fe", "s1", "web-shop", "working", { tab_name: "Claude Code" }),
      agent("a-lead", "s1", "web-shop", "working", { app: "cursor", program_name: "Cursor", tab_name: "x" }),
    ];
    const terminals = [
      term("a-fe", { "org.role": "frontend" }),
      term("a-lead", { "org.role": "Lead" }),
    ];
    const { zones } = buildOrg({ spaces, agents, terminals });
    const z = zones.find((x) => x.id === "project:web-shop");
    assert.equal(z.seats.find((s) => s.agent?.address === "a-fe").role, "Frontend");
    const lead = z.seats.find((s) => s.agent?.address === "a-lead");
    assert.equal(lead.lead, true);
    assert.equal(lead.role, "lead");
    // No duplicate empty Frontend desk when Frontend is already filled.
    const empty = z.seats.filter((s) => !s.agent).map((s) => s.role);
    assert.ok(!empty.includes("Frontend"));
  });

  it("empty seat: dept one desk; every project the same open desks plus a "+" desk", () => {
    const spaces = [
      space("s-dev", "Development"),
      space("s-ops", "Ops"),
      space("s1", "solo"),
      space("s2", "crew"),
      space("s3", "fe-only"),
    ];
    const agents = [
      agent("dev1", "s-dev", "Development", "idle"),
      agent("ops1", "s-ops", "Ops", "idle"),
      agent("solo1", "s1", "solo", "idle"),
      agent("c1", "s2", "crew", "working", { tab_name: "Frontend" }),
      agent("c2", "s2", "crew", "working", { tab_name: "Backend", app: "cursor", program_name: "Cursor" }),
      agent("fe1", "s3", "fe-only", "working", { tab_name: "Frontend" }),
    ];
    const terminals = [
      term("dev1"),
      term("ops1"),
      term("solo1", { "org.role": "lead" }),
      term("c1", { "org.role": "Frontend" }),
      term("c2", { "org.role": "Backend" }),
      term("fe1", { "org.role": "Frontend" }),
    ];
    const { zones } = buildOrg({ spaces, agents, terminals });

    const dev = zones.find((z) => z.id === "dept:development");
    assert.deepEqual(dev.seats.filter((s) => !s.agent).map((s) => s.role), ["helper"]);

    const ops = zones.find((z) => z.id === "dept:ops");
    assert.deepEqual(ops.seats.filter((s) => !s.agent).map((s) => s.role), ["monitor"]);

    // Every project, whatever its agent count: Frontend/Backend nobody holds, then "+" with the rest (Docs among them).
    const vac = (id) => zones.find((z) => z.id === id).seats.filter((s) => !s.agent);
    const roles = (id) => vac(id).map((s) => s.role);
    const plus = (id) => vac(id).at(-1);
    assert.deepEqual(roles("project:solo"), ["Frontend", "Backend", "more"]);
    assert.deepEqual(roles("project:fe-only"), ["Backend", "more"]);
    assert.deepEqual(roles("project:crew"), ["more"]);
    for (const id of ["project:solo", "project:fe-only", "project:crew"]) {
      assert.equal(plus(id).plus, true);
      assert.deepEqual(plus(id).suggest, ["Test", "DevOps", "review", "Docs"]);
    }
    assert.ok(!vac("dept:development").some((s) => s.plus), "department rooms have no + desk");
  });

  it("the + desk drops roles already held and a label-only project has no open desks", () => {
    const spaces = [space("s1", "full")];
    const agents = [agent("t1", "s1", "full", "working", { tab_name: "Test" }), agent("r1", "s1", "full", "idle")];
    const terminals = [term("t1", { "org.role": "Test" }), term("r1", { "org.role": "review" }),
      term("x1", { "org.project": "ghost" })];
    const { zones } = buildOrg({ spaces, agents: [...agents, agent("x1", "s1", "full", "idle")], terminals });
    const full = zones.find((z) => z.id === "project:full");
    assert.deepEqual(full.seats.filter((s) => s.plus)[0].suggest, ["DevOps", "Docs"]);
    const ghost = zones.find((z) => z.id === "project:ghost");
    assert.ok(ghost && !ghost.seats.some((s) => !s.agent), "a project without a space shows no open desks");
  });

  it("zone order: Development, shared, Ops, then projects by agent count", () => {
    const spaces = [
      space("s-dev", "Development"),
      space("s-ops", "Ops"),
      space("s-a", "alpha"),
      space("s-b", "beta"),
    ];
    const agents = [
      agent("d1", "s-dev", "Development", "idle"),
      agent("o1", "s-ops", "Ops", "idle"),
      agent("a1", "s-a", "alpha", "idle"),
      agent("b1", "s-b", "beta", "working"),
      agent("b2", "s-b", "beta", "working", { app: "cursor", program_name: "Cursor", tab_name: "Backend" }),
    ];
    const terminals = [
      term("d1"), term("o1"), term("a1"),
      term("b1", { "org.role": "Frontend" }),
      term("b2", { "org.role": "Backend" }),
    ];
    const { zones } = buildOrg({ spaces, agents, terminals });
    const ids = zones.map((z) => z.id);
    assert.equal(ids[0], "dept:development");
    assert.equal(ids[1], "shared");
    assert.equal(ids[2], "dept:ops");
    const projIds = ids.filter((id) => id.startsWith("project:"));
    assert.deepEqual(projIds, ["project:beta", "project:alpha"]);
  });

  it("unnamed lead titles: Genel şef / Nöbetçi / Şef", () => {
    const spaces = [
      space("s-dev", "Development"),
      space("s-ops", "Ops"),
      space("s1", "web-shop"),
    ];
    const agents = [
      agent("d1", "s-dev", "Development", "idle"),
      agent("o1", "s-ops", "Ops", "idle", { app: "codex", program_name: "Codex" }),
      agent("p1", "s1", "web-shop", "idle", { app: "cursor", program_name: "Cursor" }),
    ];
    const terminals = [term("d1"), term("o1"), term("p1")];
    const { zones } = buildOrg({ spaces, agents, terminals });
    assert.equal(zones.find((z) => z.id === "dept:development").seats.find((s) => s.lead).role, "generalLead");
    assert.equal(zones.find((z) => z.id === "dept:ops").seats.find((s) => s.lead).role, "onCall");
    assert.equal(zones.find((z) => z.id === "project:web-shop").seats.find((s) => s.lead).role, "lead");
  });

  it("custom departments from config become rooms", () => {
    const config = {
      departments: [
        { id: "design", name: "Design", color: "#f5c2e7", match: { space: "Brand" } },
      ],
    };
    const spaces = [space("s-brand", "Brand")];
    const agents = [agent("a1", "s-brand", "Brand", "working")];
    const terminals = [term("a1")];
    const { zones } = buildOrg({ spaces, agents, terminals, config });
    const design = zones.find((z) => z.id === "dept:design");
    assert.ok(design);
    assert.equal(design.kind, "dept");
    assert.equal(design.name, "Design");
    assert.equal(design.color, "#f5c2e7");
    assert.ok(design.seats.some((s) => s.agent?.address === "a1"));
    assert.ok(!zones.some((z) => z.id === "project:Brand"));
  });

  it("custom dept + org.project seats the agent in that project room", () => {
    const spaces = [space("s1", "poster")];
    const agents = [agent("a1", "s1", "poster", "working")];
    const terminals = [term("a1", { "org.dept": "tasarim", "org.project": "kampanya" })];
    const config = { departments: [{ id: "tasarim", name: "Tasarım", color: "#cba6f7" }] };
    const { zones } = buildOrg({ spaces, agents, terminals, config });
    const proj = zones.find((z) => z.id === "project:kampanya");
    assert.ok(proj, "project room exists");
    assert.equal(proj.dept, "tasarim");
    assert.ok(proj.seats.some((s) => s.agent?.address === "a1"));
    const deptRoom = zones.find((z) => z.id === "dept:tasarim");
    assert.ok(!deptRoom?.seats.some((s) => s.agent?.address === "a1"), "not stuck in the dept room");
  });

  it("org.dept=development without project seats in Development room", () => {
    const spaces = [space("s1", "web-shop"), space("sd", "Development")];
    const agents = [agent("a1", "s1", "web-shop", "working")];
    const terminals = [term("a1", { "org.dept": "development" })];
    const { zones } = buildOrg({ spaces, agents, terminals });
    const where = zones.filter((z) => z.seats.some((s) => s.agent?.address === "a1" && !s.stand)).map((z) => z.id);
    assert.deepEqual(where, ["dept:development"]);
  });

  it("project label does not steal zone.space; order-independent", () => {
    const spaces = [space("s2", "alpha"), space("s1", "web-shop")];
    const run = (agentOrder) => {
      const agents = agentOrder.map((id) =>
        id === "a2" ? agent("a2", "s2", "alpha", "working") : agent("a1", "s1", "web-shop", "working"));
      const terminals = [
        term("a2", { "org.dept": "development", "org.project": "web-shop" }),
        term("a1"),
      ];
      return buildOrg({ spaces, agents, terminals });
    };
    for (const order of [["a2", "a1"], ["a1", "a2"]]) {
      const { zones } = run(order);
      const webShop = zones.find((z) => z.id === "project:web-shop");
      const alpha = zones.find((z) => z.id === "project:alpha");
      assert.equal(webShop.space, "s1", `webShop.space order=${order}`);
      assert.equal(alpha.space, "s2", `alpha.space order=${order}`);
      assert.ok(webShop.seats.some((s) => s.agent?.address === "a2"));
      assert.ok(webShop.seats.some((s) => s.agent?.address === "a1"));
    }
  });

  it("dept room space not stolen by labeled agent; order-independent", () => {
    const spaces = [space("s1", "web-shop"), space("so", "srv", { machine: "m1" })];
    const config = { departments: [{ id: "ops", name: "Ops", match: { machine: "m1" } }] };
    const run = (agentOrder) => {
      const agents = agentOrder.map((id) =>
        id === "a1" ? agent("a1", "s1", "web-shop", "working") : agent("a3", "so", "srv", "working"));
      const terminals = [term("a1", { "org.dept": "ops" }), term("a3")];
      return buildOrg({ spaces, agents, terminals, config });
    };
    for (const order of [["a1", "a3"], ["a3", "a1"]]) {
      const { zones } = run(order);
      const ops = zones.find((z) => z.id === "dept:ops");
      assert.equal(ops.space, "so", `dept:ops.space order=${order}`);
      assert.equal(zones.find((z) => z.id === "project:srv"), undefined, `no project:srv order=${order}`);
      assert.ok(ops.seats.some((s) => s.agent?.address === "a1"));
      assert.ok(ops.seats.some((s) => s.agent?.address === "a3"));
    }
  });

  it("ops + org.project seats in that project room", () => {
    const spaces = [space("s1", "web-shop"), space("s2", "alpha")];
    const config = { assign: { s2: "ops" } };
    const agents = [agent("a1", "s1", "web-shop", "working"), agent("a2", "s2", "alpha", "working")];
    const terminals = [term("a1", { "org.dept": "ops", "org.project": "alpha" }), term("a2")];
    const { zones } = buildOrg({ spaces, agents, terminals, config });
    const where = zones.filter((z) => z.seats.some((s) => s.agent?.address === "a1" && !s.stand)).map((z) => z.id);
    assert.deepEqual(where, ["project:alpha"]);
    assert.equal(zones.find((z) => z.id === "project:alpha").dept, "ops");
  });

  it("agent label does not flip an existing project's dept (order-independent)", () => {
    const spaces = [space("s1", "web-shop"), space("s2", "poster")];
    const config = { departments: [{ id: "tasarim", name: "Tasarım" }] };
    for (const reverse of [false, true]) {
      const agents = [agent("a1", "s1", "web-shop", "working"), agent("a2", "s2", "poster", "working")];
      if (reverse) agents.reverse();
      const terminals = [term("a1"), term("a2", { "org.dept": "tasarim", "org.project": "web-shop" })];
      const { zones } = buildOrg({ spaces, agents, terminals, config });
      assert.equal(zones.find((z) => z.id === "project:web-shop").dept, "development", `order reverse=${reverse}`);
      assert.ok(zones.find((z) => z.id === "project:web-shop").seats.some((s) => s.agent?.address === "a2"));
    }
  });

  it("a space filed under a department by its own name is that department's room", () => {
    // The project space first, so the name check (not array order) picks the room.
    const spaces = [space("s2", "tarayici"), space("s1", "Siber Güvenlik")];
    const config = { departments: [{ id: "siber-guvenlik", name: "Siber Güvenlik" }], assign: { s1: "siber-guvenlik", s2: "siber-guvenlik" } };
    // Empty room (only a shell): still the room, not a project.
    let { zones } = buildOrg({ spaces, agents: [], terminals: [], config });
    assert.equal(zones.find((z) => z.id === "dept:siber-guvenlik")?.space, "s1");
    assert.equal(zones.find((z) => z.id === "project:Siber Güvenlik"), undefined);
    // An agent in that space sits in the room; one in another assigned space stays a project.
    const agents = [agent("a1", "s1", "Siber Güvenlik", "working"), agent("a2", "s2", "tarayici", "working")];
    ({ zones } = buildOrg({ spaces, agents, terminals: [term("a1"), term("a2")], config }));
    const room = zones.find((z) => z.id === "dept:siber-guvenlik");
    assert.equal(room.space, "s1");
    assert.ok(room.seats.some((s) => s.agent?.address === "a1"));
    assert.equal(zones.find((z) => z.id === "project:Siber Güvenlik"), undefined);
    assert.equal(zones.find((z) => z.id === "project:tarayici").dept, "siber-guvenlik");
  });

  it("done agent is drawn in shared but kept on its project", () => {
    const spaces = [space("s1", "web-shop")];
    const agents = [agent("a1", "s1", "web-shop", "done")];
    const terminals = [term("a1", { "org.role": "lead" })];
    const { zones } = buildOrg({ spaces, agents, terminals });
    const proj = zones.find((z) => z.id === "project:web-shop");
    assert.ok(proj.seats.some((s) => s.agent?.address === "a1"));
    const shared = zones.find((z) => z.id === "shared");
    assert.ok(shared.seats.some((s) => s.agent?.address === "a1" && s.stand));
  });

  it("needs and counts", () => {
    const spaces = [space("s1", "acme-api")];
    const agents = [
      agent("w", "s1", "acme-api", "working"),
      agent("b", "s1", "acme-api", "blocked", { tab_name: "Backend", app: "cursor", program_name: "Cursor" }),
      agent("d", "s1", "acme-api", "done"),
      agent("i", "s1", "acme-api", "idle"),
    ];
    const terminals = [term("w"), term("b"), term("d"), term("i")];
    const { needs, counts } = buildOrg({ spaces, agents, terminals });
    assert.equal(counts.working, 1);
    assert.equal(counts.blocked, 1);
    assert.equal(counts.done, 1);
    assert.equal(counts.idle, 1);
    assert.equal(needs.length, 1);
    assert.equal(needs[0].address, "b");
    assert.equal(needs[0].role, "Backend");
  });
});

describe("bindOrg + org config load", () => {
  it("keeps config null until read finishes; then applies hq-org.json", async () => {
    let resolveRead;
    const pending = new Promise((r) => { resolveRead = r; });
    bindOrg({
      spaces: () => [space("s-brand", "Brand")],
      agents: () => [agent("a1", "s-brand", "Brand", "idle")],
      terminals: () => [term("a1")],
      appHome: () => "/tmp/fake-home",
      readTextFile: async (path) => {
        assert.equal(path, "/tmp/fake-home/hq-org.json");
        await pending;
        return JSON.stringify({
          departments: [{ id: "design", name: "Design", color: "#f5c2e7", match: { space: "Brand" } }],
        });
      },
    });
    const before = org();
    assert.ok(!before.zones.some((z) => z.id === "dept:design"));
    resolveRead();
    await pending;
    // Let the async refresh settle.
    await new Promise((r) => setTimeout(r, 20));
    const after = org();
    assert.ok(after.zones.some((z) => z.id === "dept:design"));
  });
});

describe("demo organisation", () => {
  it("uses isolated fixture inputs and builds departments, projects, and conversation links", () => {
    let liveCalls = 0;
    bindOrg({
      spaces: () => { liveCalls++; return [space("private", "Private Client")]; },
      agents: () => { liveCalls++; return [agent("private-agent", "private", "Private Client", "working")]; },
      terminals: () => { liveCalls++; return []; },
      shared: (key) => key === "hq.demo" ? true : null,
    });
    const model = org();
    assert.equal(liveCalls, 0);
    assert.deepEqual(model.departments.map((d) => d.name), ["Development", "Ops", "Design"]);
    for (const name of ["acme-api", "web-shop", "mobile-app", "docs-site", "brand-kit"]) {
      assert.ok(model.zones.some((z) => z.kind === "project" && z.name === name), name);
    }
    assert.ok(model.links.length > 0);
    assert.ok(orgSources().terminals.every((t) => t.labels["hq.msg.at"] > 0));
  });
});
