// Organisation model: spaces/agents/terminals → zones for the canvas and tree.
// buildOrg is pure (node --test); org() reads live herdr data after bindOrg().
// Stock colours, kept here so this file stays herdr-free for unit tests; views draw them through ink() (palette.js).
import { FIXTURES } from "./fixtures.js";
import { projectsInOrder } from "./orgstore.js";

const P = { blue: "#59c2ff", peach: "#ff8f40", teal: "#95e6cb", mauve: "#d2a6ff", pink: "#f29668", yellow: "#ffb454" };
export const SERIES = [P.blue, P.peach, P.mauve, P.teal, P.pink, P.yellow];

const STANDARD = ["Frontend", "Backend", "DevOps", "Test", "Docs"];
export const OPEN_ROLES = ["Frontend", "Backend"];
const MORE_ROLES = ["Test", "DevOps", "review"];
const TAB_ROLES = {
  frontend: "Frontend", backend: "Backend", devops: "DevOps", test: "Test", docs: "Docs",
  şef: "lead", sef: "lead", lead: "lead", review: "review", inceleme: "review",
};

const DEPT_META = {
  development: { id: "dept:development", name: "Development", kind: "dept", dept: "development", color: P.blue, meta: "generalWork" },
  ops: { id: "dept:ops", name: "Ops", kind: "dept", dept: "ops", color: P.peach, meta: "serverRoom" },
  shared: { id: "shared", name: "shared", kind: "shared", dept: "shared", color: P.teal, meta: "" },
};

const CONFIG_TTL_MS = 30_000;
export const MESSAGE_TTL_MS = 15 * 60_000;

let live = {
  spaces: () => [],
  agents: () => [],
  terminals: () => [],
  appHome: null,
  readTextFile: null,
  shared: null,
};

export const orgSources = () => {
  if (live.shared?.("hq.demo") !== true) return { spaces: live.spaces(), agents: live.agents(), terminals: live.terminals() };
  const demo = FIXTURES["hq.demoOrg"];
  return { ...demo, terminals: demo.terminals.map((t) => ({ ...t, labels: { ...t.labels, "hq.msg.at": Date.now() + t.labels["hq.msg.at"] } })) };
};

/** Cached hq-org.json; null until the first read finishes (or when unbound). */
let cachedConfig = null;
let configLoadedAt = 0;
let configLoading = false;

/** Wire herdr getters so org() can stay free of a static herdr import (node tests). */
export function bindOrg(api) {
  live = { ...live, ...api };
  // Kick a read when file APIs appear; keep sync org() until it lands.
  if (live.appHome && live.readTextFile) {
    configLoadedAt = 0;
    refreshConfig();
  }
}

async function refreshConfig() {
  if (!live.appHome || !live.readTextFile || configLoading) return;
  configLoading = true;
  try {
    const path = `${live.appHome()}/hq-org.json`;
    const text = await live.readTextFile(path);
    if (text == null || text === "") {
      cachedConfig = null;
    } else {
      try {
        cachedConfig = JSON.parse(text);
      } catch {
        cachedConfig = null;
      }
    }
    configLoadedAt = Date.now();
  } catch {
    cachedConfig = null;
    configLoadedAt = Date.now();
  } finally {
    configLoading = false;
  }
}

export function org() {
  const sources = orgSources();
  if (live.shared?.("hq.demo") === true) return buildOrg({ ...sources, config: { departments: [{ id: "Design", name: "Design" }], assign: { "demo-design": "Design", "demo-brand-kit": "Design" } } });
  if (live.appHome && live.readTextFile) {
    const age = Date.now() - configLoadedAt;
    if (!configLoadedAt || age >= CONFIG_TTL_MS) refreshConfig();
  }
  return buildOrg({
    ...sources,
    config: mergeConfig(cachedConfig, live.shared ? live.shared("hq.org") : null),
  });
}

/**
 * One config from the optional file (hq-org.json) and what the sidebar saved in
 * shared("hq.org"). Wrong shapes are dropped, never thrown on: this runs during render.
 * Shape: { departments: [{ id, name, color?, match? }], assign: { [spaceId]: deptId }, projectOrder: { [deptId]: [spaceId] } }.
 */
export function mergeConfig(file, store) {
  const depts = [], seen = new Set(), assign = {}, projectOrder = {};
  for (const src of [file, store]) {
    if (!src || typeof src !== "object") continue;
    for (const d of Array.isArray(src.departments) ? src.departments : []) {
      if (!d || typeof d !== "object") continue;
      const id = String(d.id ?? d.name ?? "").trim();
      if (!id || seen.has(id)) continue;
      seen.add(id);
      depts.push({ ...d, id, name: String(d.name ?? id) });
    }
    const a = src.assign;
    if (a && typeof a === "object" && !Array.isArray(a)) {
      for (const [k, v] of Object.entries(a)) if (typeof v === "string" && v) assign[k] = v;
    }
    const po = src.projectOrder;
    if (po && typeof po === "object" && !Array.isArray(po)) {
      for (const [k, v] of Object.entries(po)) if (Array.isArray(v)) projectOrder[k] = v.filter((id) => typeof id === "string" && id);
    }
  }
  return { departments: depts, assign, projectOrder };
}

/** The department a space falls into by the rules alone (no manual assignment). */
export const naturalDept = (space, config = null) => inferDept(space, mergeConfig(config, null));

function norm(s) {
  return String(s ?? "")
    .trim()
    .toLowerCase()
    .replace(/\u0130/g, "i") // İ
    .replace(/i\u0307/g, "i") // i + combining dot (İ.toLowerCase in some engines)
    .replace(/ı/g, "i")
    .replace(/ğ/g, "g")
    .replace(/ü/g, "u")
    .replace(/ş/g, "s")
    .replace(/ö/g, "o")
    .replace(/ç/g, "c");
}

function roleFromTab(tabName) {
  const n = norm(tabName);
  for (const [k, v] of Object.entries(TAB_ROLES)) {
    const nk = norm(k);
    if (n === nk || n.includes(nk)) return v;
  }
  return null;
}

/** Map label/tab values onto TAB_ROLES / STANDARD names (case + Turkish-insensitive). */
function normalizeRole(raw) {
  if (raw == null || raw === "") return null;
  const n = norm(raw);
  for (const [k, v] of Object.entries(TAB_ROLES)) {
    if (n === norm(k) || n === norm(v)) return v;
  }
  for (const r of STANDARD) {
    if (n === norm(r)) return r;
  }
  return String(raw);
}

function displayRole(role) {
  return role || "agent";
}

function isClaude(agent) {
  const k = norm(agent?.app ?? agent?.program?.key ?? agent?.program?.name);
  return k.includes("claude");
}

function matchConfig(space, config) {
  for (const d of config?.departments ?? []) {
    const m = d.match ?? {};
    if (m.space != null && space.name === m.space) return d;
    if (m.machine !== undefined && (space.machine ?? null) === m.machine) return d;
    if (m.folder && space.folder && space.folder.includes(m.folder)) return d;
  }
  return null;
}

function builtinDeptId(hit) {
  if (!hit) return null;
  const id = norm(hit.id);
  const name = norm(hit.name);
  if (id === "ops" || name === "ops") return "ops";
  if (id === "development" || id === "dev" || name === "development") return "development";
  if (id === "shared" || name === "shared" || name === "ortak alan") return "shared";
  return null;
}

function inferDept(space, config) {
  const hit = matchConfig(space, config);
  if (hit) {
    const builtin = builtinDeptId(hit);
    if (builtin) return builtin;
    return hit.id || hit.name;
  }
  if (norm(space.name) === "ops" || space.machine) return "ops";
  return "development";
}

function agentPayload(agent, term, subs) {
  const labels = term?.labels ?? {};
  const ctxRaw = labels["agent.context"] ?? labels["claude.context"] ?? labels["codex.context"] ?? labels["agy.context"];
  const ctx = ctxRaw != null && ctxRaw !== "" ? Math.max(0, Math.min(100, Number(ctxRaw))) : null;
  return {
    address: agent.address,
    name: agent.program?.name ?? agent.app ?? agent.title ?? agent.address,
    app: agent.app ?? agent.program?.key ?? null,
    status: agent.status,
    ctx: Number.isFinite(ctx) ? ctx : null,
    subs,
  };
}

/**
 * @param {{ spaces?: any[], agents?: any[], terminals?: any[], config?: any }} input
 */
export function buildOrg({ spaces = [], agents = [], terminals = [], config: rawConfig = null, now = Date.now() } = {}) {
  const config = mergeConfig(rawConfig, null);
  const termBy = new Map((terminals ?? []).map((t) => [t.address, t]));
  const spaceBy = new Map((spaces ?? []).map((s) => [s.id, s]));

  const subsOf = new Map();
  for (const t of terminals ?? []) {
    if (!t.parent || t.state === "exited" || t.state === "ended") continue;
    subsOf.set(t.parent, (subsOf.get(t.parent) ?? 0) + 1);
  }

  /** @type {Map<string, { id, name, kind, dept, color, meta, space, seats, racks, _projIdx? }>} */
  const zones = new Map();
  const ensure = (key, factory) => {
    if (!zones.has(key)) zones.set(key, factory());
    return zones.get(key);
  };

  ensure("dept:development", () => ({ ...DEPT_META.development, space: null, seats: [], racks: [] }));
  ensure("dept:ops", () => ({ ...DEPT_META.ops, space: null, seats: [], racks: [] }));
  ensure("shared", () => ({ ...DEPT_META.shared, space: null, seats: [], racks: [], meta: "breakReview" }));

  const customDeptMeta = new Map();
  for (const d of config?.departments ?? []) {
    if (builtinDeptId(d)) continue;
    const id = d.id || d.name;
    if (!id) continue;
    customDeptMeta.set(id, d);
    ensure(`dept:${id}`, () => ({
      id: `dept:${id}`,
      name: d.name || id,
      kind: "dept",
      dept: id,
      color: d.color || SERIES[customDeptMeta.size % SERIES.length],
      meta: "",
      space: null,
      seats: [],
      racks: [],
    }));
  }

  const resolveAssigned = (id) => {
    if (!id) return null;
    if (id === "development" || id === "ops") return id;
    return customDeptMeta.has(id) ? id : null;
  };

  let projectIdx = 0;
  const projectKey = (name) => `project:${name}`;
  // Two spaces with the same name (different folders) get a card each: a duplicated name is keyed by space id.
  // A project label names a project, so it resolves to the first space of that name.
  const named = new Map();
  for (const s of spaces ?? []) named.set(s.name, (named.get(s.name) ?? 0) + 1);
  const keyFor = (s) => ((named.get(s.name) ?? 0) > 1 ? `${s.name}#${s.id}` : s.name);
  const labelKey = (label) => { const s = (spaces ?? []).find((v) => v.name === label); return s ? keyFor(s) : label; };

  const ensureProject = (key, space, name = key) => ensure(projectKey(key), () => {
    const color = SERIES[projectIdx % SERIES.length];
    projectIdx += 1;
    return {
      id: projectKey(key),
      name,
      kind: "project",
      dept: "development",
      color,
      meta: space?.branch ? String(space.branch) : (space?.folder ? String(space.folder).split("/").pop() : ""),
      space: space?.id ?? null,
      seats: [],
      racks: [],
    };
  });

  // Point dept zones at their namesake spaces when present.
  for (const s of spaces ?? []) {
    if (norm(s.name) === "development") {
      const z = zones.get("dept:development");
      z.space = s.id;
    }
    if (norm(s.name) === "ops") {
      const z = zones.get("dept:ops");
      z.space = s.id;
      z.meta = s.machine ? `remote:${s.machine}` : "serverRoom";
    }
    const own = resolveAssigned(config.assign[s.id]);
    if (own && own !== "development" && own !== "ops") {
      // A space filed under a department by that department's own name is its room.
      const z = zones.get(`dept:${own}`);
      if (z && !z.space && norm(s.name) === norm(z.name)) z.space = s.id;
    }
    const hit = matchConfig(s, config);
    if (hit && !builtinDeptId(hit)) {
      const id = hit.id || hit.name;
      const z = zones.get(`dept:${id}`);
      if (z && !z.space) z.space = s.id;
    }
  }

  // Ops racks: one per distinct machine among ops-bound spaces.
  {
    const opsZone = zones.get("dept:ops");
    const seen = new Set();
    for (const s of spaces ?? []) {
      if (inferDept(s, config) !== "ops" && norm(s.name) !== "ops") continue;
      const name = s.machine ?? "thisComputer";
      if (seen.has(name)) continue;
      seen.add(name);
      opsZone.racks.push({ name, note: s.machine ? "ssh" : "local", level: "ok" });
    }
    if (opsZone.racks.length) opsZone.meta = `machines:${opsZone.racks.length}`;
  }

  const placed = []; // { zoneKey, seat, agent, labels }

  for (const agent of agents ?? []) {
    const term = termBy.get(agent.address);
    if (term?.parent) continue; // sub-agent: counted under parent.subs

    const labels = term?.labels ?? {};
    const space = spaceBy.get(agent.space) ?? { id: agent.space, name: agent.space_name ?? "?", folder: "", machine: null, branch: null };

    const labeledDeptRaw = labels["org.dept"] ? norm(labels["org.dept"]) : null;
    let dept;
    if (labeledDeptRaw === "ops" || labeledDeptRaw === "development" || labeledDeptRaw === "shared") {
      dept = labeledDeptRaw;
    } else if (labeledDeptRaw && (customDeptMeta.has(labels["org.dept"]) || customDeptMeta.has(labeledDeptRaw))) {
      dept = customDeptMeta.has(labels["org.dept"]) ? labels["org.dept"] : labeledDeptRaw;
    } else {
      dept = inferDept(space, config);
    }

    // A project moved by hand keeps its own room and changes department (a label still wins).
    const assigned = !labels["org.dept"] ? resolveAssigned(config.assign[space.id]) : null;

    const labeledProject = labels["org.project"] ? String(labels["org.project"]) : null;
    const role = normalizeRole(labels["org.role"])
      || roleFromTab(agent.tab_name)
      || roleFromTab(agent.pane_name)
      || "agent";

    let zoneKey;
    if (assigned && !labeledProject && zones.get(`dept:${assigned}`)?.space === space.id) {
      zoneKey = `dept:${assigned}`;
    } else if (assigned) {
      zoneKey = projectKey(labeledProject ? labelKey(labeledProject) : keyFor(space));
    } else if (dept === "shared") {
      zoneKey = "shared";
    } else if (dept === "ops") {
      // Project label wins over the Ops room (menu can target an Ops-assigned project).
      zoneKey = labeledProject ? projectKey(labelKey(labeledProject)) : "dept:ops";
    } else if (dept === "development") {
      if (labeledProject) zoneKey = projectKey(labelKey(labeledProject));
      // Explicit org.dept=development (no project) → Development room, not the agent's space project.
      else if (labeledDeptRaw === "development" || norm(space.name) === "development") zoneKey = "dept:development";
      else zoneKey = projectKey(keyFor(space));
    } else {
      // Custom department: a project label seats there under this dept; else the dept room.
      if (labeledProject) {
        zoneKey = projectKey(labelKey(labeledProject));
      } else {
        if (!zones.has(`dept:${dept}`)) {
          ensure(`dept:${dept}`, () => ({
            id: `dept:${dept}`,
            name: String(dept),
            kind: "dept",
            dept,
            color: SERIES[zones.size % SERIES.length],
            meta: "",
            space: null,
            seats: [],
            racks: [],
          }));
        }
        zoneKey = `dept:${dept}`;
      }
    }

    if (zoneKey.startsWith("project:")) {
      const pkey = zoneKey.slice("project:".length), pname = labeledProject ?? space.name;
      // Real space (same name) owns the zone pointer; a project label must not steal it.
      const realSpace = labeledProject ? (spaces ?? []).find((s) => s.name === pname) ?? null : spaceBy.get(space.id) ?? null;
      ensureProject(pkey, labeledProject
        ? (realSpace ?? { id: null, name: pname, folder: null, branch: null })
        : space, pname);
      const z = zones.get(zoneKey);
      if (realSpace) {
        const a = resolveAssigned(config.assign[realSpace.id]);
        z.dept = a ?? inferDept(realSpace, config);
      } else if (labeledProject) {
        // Label-born project with no matching space: dept comes from the agent label only.
        z.dept = dept;
      } else {
        if (!z.space) z.space = space.id;
        if (assigned) z.dept = assigned;
        else if (dept !== "development") z.dept = dept;
      }
    } else if (zoneKey.startsWith("dept:") && !zones.get(zoneKey).space) {
      // Room pointer only from unlabeled agents (or the covering loop); a labeled move must not steal it.
      if (!labels["org.dept"]) zones.get(zoneKey).space = space.id;
    }

    const seat = {
      role: displayRole(role),
      lead: role === "lead",
      agent: agentPayload(agent, term, subsOf.get(agent.address) ?? 0),
    };
    zones.get(zoneKey).seats.push(seat);
    placed.push({ zoneKey, seat, agent, role, labels });

    // Done / review: also stand in the shared lounge (still keep project seat).
    if (agent.status === "done" || role === "review") {
      zones.get("shared").seats.push({
        role: role === "review" ? "review" : "break",
        lead: false,
        agent: { ...seat.agent },
        stand: true,
      });
    }
  }

  // Every space is somewhere, agents or not: the sidebar is how you reach it.
  {
    const covered = new Set([...zones.values()].map((z) => z.space).filter(Boolean));
    for (const s of spaces ?? []) {
      if (covered.has(s.id)) continue;
      const assigned = resolveAssigned(config.assign[s.id]);
      const dept = assigned ?? inferDept(s, config);
      const room = zones.get(`dept:${dept}`);
      if (!assigned && dept !== "development" && room && !room.space) { room.space = s.id; covered.add(s.id); continue; }
      const z = ensureProject(keyFor(s), s, s.name);
      if (!z.space) z.space = s.id;
      z.dept = dept;
      covered.add(s.id);
    }
  }

  // Lead: org.role=lead wins; else first Claude in the zone.
  for (const z of zones.values()) {
    if (z.kind === "shared") continue;
    const hasLabeledLead = z.seats.some((s) => s.lead);
    if (hasLabeledLead) {
      // Only the labeled lead(s) stay lead; clear inferred ones — already set from role.
      continue;
    }
    const claude = z.seats.find((s) => s.agent && isClaude({ app: s.agent.app, program: { name: s.agent.name } }));
    if (claude) claude.lead = true;
    else if (z.seats[0]?.agent) z.seats[0].lead = true;
  }

  // An unnamed lead is called by what it leads; unnamed others stay "Ajan".
  const LEAD_NAME = { "dept:development": "generalLead", "dept:ops": "onCall" };
  for (const [id, z] of zones) {
    for (const s of z.seats) if (s.lead && s.role === "agent") s.role = LEAD_NAME[id] ?? "lead";
  }

  // Empty seats. A department room keeps one open desk. Every project with a space shows an open desk for
  // each of OPEN_ROLES nobody holds, then a "+" desk that suggests the remaining roles.
  for (const z of zones.values()) {
    if (z.kind === "shared") continue;
    const filled = z.seats.filter((s) => s.agent);
    if (z.kind === "dept") {
      if (filled.length) z.seats.push({ role: z.dept === "ops" ? "monitor" : "helper", lead: false, agent: null });
      continue;
    }
    if (!z.space) continue; // a label-only project has nowhere to open an agent
    const have = new Set(filled.map((s) => s.role));
    const open = OPEN_ROLES.filter((r) => !have.has(r));
    for (const r of open) z.seats.push({ role: r, lead: false, agent: null });
    const suggest = [...new Set([...MORE_ROLES, ...STANDARD])].filter((r) => !have.has(r) && !open.includes(r));
    z.seats.push({ role: "more", lead: false, agent: null, plus: true, suggest });
  }

  // Shared meta.
  {
    const sh = zones.get("shared");
    const n = sh.seats.length;
    sh.meta = n ? `people:${n}` : "empty";
  }

  const needs = [];
  for (const a of agents ?? []) {
    if (a.status !== "blocked") continue;
    const term = termBy.get(a.address);
    if (term?.parent) continue;
    const role = displayRole(normalizeRole((term?.labels ?? {})["org.role"]) || roleFromTab(a.tab_name) || "agent");
    const who = a.program?.name ?? a.app ?? "agent";
    needs.push({
      address: a.address,
      space: a.space_name ?? "?", role, who,
    });
  }

  const counts = { working: 0, blocked: 0, done: 0, idle: 0 };
  for (const a of agents ?? []) {
    if (termBy.get(a.address)?.parent) continue;
    if (counts[a.status] != null) counts[a.status] += 1;
  }

  // Order: Development, the shared lounge, Ops, custom depts, then projects, busiest first (stable).
  const out = [];
  const pushDept = (id) => {
    const z = zones.get(id);
    if (z && (z.seats.length || z.racks.length || z.space)) out.push(cleanZone(z));
  };
  pushDept("dept:development");
  out.push(cleanZone(zones.get("shared")));
  pushDept("dept:ops");
  for (const id of customDeptMeta.keys()) pushDept(`dept:${id}`);
  // Custom depts created only via labels (not in config list).
  for (const [id, z] of zones) {
    if (!id.startsWith("dept:")) continue;
    if (id === "dept:development" || id === "dept:ops") continue;
    if (customDeptMeta.has(z.dept)) continue;
    if (z.seats.length || z.racks.length || z.space) out.push(cleanZone(z));
  }
  const filled = (z) => z.seats.filter((s) => s.agent).length;
  const projects = [...zones].filter(([id]) => id.startsWith("project:")).map(([, z]) => z);
  // Then, per department, the order the person saved (hq.org projectOrder); unsaved projects keep that default.
  const byDept = new Map();
  for (const [z] of projects.map((z, i) => [z, i]).sort((a, b) => filled(b[0]) - filled(a[0]) || a[1] - b[1])) {
    if (!byDept.has(z.dept)) byDept.set(z.dept, []);
    byDept.get(z.dept).push(z);
  }
  for (const [dept, list] of byDept) for (const z of projectsInOrder(config, dept, list)) out.push(cleanZone(z));

  // Departments in display order, for the sidebar and the "move to" menu.
  const departments = [
    { id: "development", name: "Development", color: DEPT_META.development.color, builtin: true },
    { id: "ops", name: "Ops", color: DEPT_META.ops.color, builtin: true },
  ];
  for (const [id, z] of zones) {
    if (!id.startsWith("dept:") || id === "dept:development" || id === "dept:ops") continue;
    departments.push({ id: z.dept, name: z.name, color: z.color, builtin: false });
  }

  const agentByAddress = new Map((agents ?? []).filter((a) => !termBy.get(a.address)?.parent).map((a) => [a.address, a]));
  const latestLinks = new Map();
  for (const [to, term] of termBy) {
    const from = term.labels?.["hq.msg.from"], at = Number(term.labels?.["hq.msg.at"]);
    if (!from || from === to || !Number.isFinite(at) || at > now || now - at > MESSAGE_TTL_MS || !agentByAddress.has(from) || !agentByAddress.has(to)) continue;
    const key = `${from}\0${to}`, previous = latestLinks.get(key);
    if (!previous || at > previous.at) latestLinks.set(key, { from, to, at, active: agentByAddress.get(to).status === "working" });
  }
  return { zones: out, departments, needs, counts, links: [...latestLinks.values()] };
}

function cleanZone(z) {
  return {
    id: z.id,
    name: z.name,
    kind: z.kind,
    dept: z.dept,
    color: z.color,
    meta: z.meta,
    space: z.space,
    seats: z.seats.map((s) => ({
      role: s.role,
      lead: !!s.lead,
      agent: s.agent,
      ...(s.stand ? { stand: true } : {}),
      ...(s.plus ? { plus: true, suggest: s.suggest } : {}),
    })),
    racks: z.racks ?? [],
  };
}
