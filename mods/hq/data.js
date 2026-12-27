// Invisible fetcher: fills shared("hq.*") from helpers/*.py. Draws nothing.
import { div } from "gpui-kit";
import { t } from "./i18n/index.js";
import { SAMPLE_MS, recordWaits } from "./waits.js";
import {
  appHome, checking, exec, machines, notify, readTextFile, setShared, shared, spaces, agents, terminals, panes, window,
} from "herdr";
import { parseFacts } from "./opsview.js";
import { logQuota, parseCredits, parseLog, sweepCredits } from "./limits.js";
import { dateText, providerName } from "./usage.js";

const OPS_KEY = "hq.ops.hist";
const LAST_OK_KEY = "hq.lastOkAt";

const JOBS = [
  { key: "opsJobs", script: "ops.py", every: 5 * 60e3, timeout: 15000 },
  { key: "quota", script: "quota.py", every: 5 * 60e3, timeout: 120000 },
  { key: "tokens", script: "tokens.py", every: 5 * 60e3, timeout: 180000 },
  { key: "rtk", script: "rtk.py", every: 2 * 60e3, timeout: 90000 },
  { key: "ctx", script: "ctxmode.py", every: 2 * 60e3, timeout: 30000 },
  { key: "skills", script: "skills.py", every: 60e3, timeout: 180000 },
  { key: "ops", script: "ops.py", every: 30e3, timeout: 60000 },
  { key: "update", script: "update.py", every: 6 * 3600e3, timeout: 30000 },
  { key: "today", script: "today.py", every: 3 * 60e3, timeout: 60000, args: () => [JSON.stringify(liveSpaceFolders(localSpaces()))] },
  { key: "orbit", script: "orbit.py", every: 10 * 60e3, timeout: 60000 },
  { key: "projects", script: "projects.py", every: 30 * 60e3, timeout: 95000, args: () => [JSON.stringify(liveSpaceFolders(localSpaces()))] },
];

// <pure>
const RANK = { gap: -1, ok: 0, warn: 1, down: 2 };
const HIST_BUCKET_MS = 30 * 60e3;
const HIST_N = 48;
const CPU_BUCKET_MS = 60e3;
const CPU_N = 60;
export const HOLD_MS = 15 * 60e3;

function sameBody(a, b) {
  if (a == null || b == null) return a === b;
  try {
    const ca = JSON.parse(JSON.stringify(a)); delete ca.at;
    const cb = JSON.parse(JSON.stringify(b)); delete cb.at;
    return JSON.stringify(ca) === JSON.stringify(cb);
  } catch {
    return false;
  }
}

/**
 * Decide whether to write shared state and whether to refresh lastOkAt.
 * Successful collects always touch lastOkAt (even when body is unchanged) so
 * a later single error within 15 min does not wipe good data.
 */
export function publishDecision(prev, value, lastOkMs, nowMs, holdMs = HOLD_MS) {
  if (value && value.error) {
    const age = lastOkMs != null ? nowMs - lastOkMs : Infinity;
    const prevOk = prev && !prev.error;
    if (prevOk && age < holdMs) return { write: false, touchOk: false };
  }
  const touchOk = !!(value && !value.error);
  if (sameBody(prev, value)) return { write: false, touchOk };
  return { write: true, touchOk };
}

const PASSING = ["offline", "timeout", "github"]; // failures that pass by themselves
/**
 * The projects read with what GitHub said last kept for up to a day where it could not be reached this time.
 * late: something was unreachable, so the next window show reads again.
 */
export function keepProjects(prev, next) {
  const old = new Map((prev?.projects ?? []).map((p) => [p.id, p]));
  let late = false;
  const projects = (next.projects ?? []).map((p) => {
    const was = old.get(p.id), ci = PASSING.includes(p.why?.ci), prs = PASSING.includes(p.why?.prs), kept_at = was?.kept_at ?? prev?.at;
    if (ci || prs) late = true;
    const keepCi = ci && was?.ci, keepPrs = prs && was?.merged;
    if ((!keepCi && !keepPrs) || !(next.at - kept_at < 24 * 3600e3)) return p;
    const out = { ...p, kept_at, why: { ...p.why } };
    if (keepCi) { out.ci = was.ci; delete out.why.ci; }
    if (keepPrs) {
      Object.assign(out, { speed_h: was.speed_h, merged: was.merged, weeks: was.weeks, tokens: p.tokens && { ...p.tokens, per_pr: was.tokens?.per_pr ?? null }, order: p.order && { ...p.order, prs: was.order?.prs ?? null } });
      delete out.why.prs;
    }
    return out;
  });
  return { late, value: { ...next, projects } };
}

/** Apply publishDecision.touchOk to the lastOkAt map. */
export function withTouchOk(lastOkAt, key, touchOk, nowMs) {
  if (!touchOk) return lastOkAt || {};
  const next = Object.assign({}, lastOkAt || {});
  next[key] = nowMs;
  return next;
}

/** Parse lastOkAt JSON from localStorage (or "{}"). */
export function parseLastOkAt(raw) {
  try {
    const v = JSON.parse(raw || "{}");
    return v && typeof v === "object" ? v : {};
  } catch {
    return {};
  }
}

/** Worse of two history marks (down > warn > ok/gap). */
export function worseStatus(a, b) {
  return (RANK[a] ?? 0) >= (RANK[b] ?? 0) ? a : b;
}

/** History mark for an ops snapshot (unreachable → down). */
export function markFor(snap) {
  if (!snap || snap.error != null) return "down";
  let mark = "ok";
  if ((snap.disk ?? 0) > 80) mark = "warn";
  if ((snap.mem ?? 0) > 90) mark = worseStatus(mark, "warn");
  return mark;
}

/** Weekly windows from quota providers (role + duration_ms), for tokens.py. */
export function weeklyWindows(quota) {
  const weekly = {};
  for (const p of quota?.providers || []) {
    if (!p?.ok) continue;
    const w = (p.limits || []).find((l) => l.role === "weekly");
    if (w?.resets_at != null) {
      const dur = w.duration_ms || 7 * 24 * 3600e3;
      weekly[p.id] = {
        start: w.resets_at - dur,
        end: w.resets_at,
        used: w.used,
      };
    }
  }
  return weekly;
}

/**
 * 30-minute history buckets (48 = 24h). Keeps the worst mark seen in the open bucket.
 * Skipped buckets (sleep / hidden window) are recorded as "gap" before trimming.
 * slot: { history, histAt }
 */
export function applyHistSlice(slot, mark, nowMs, n = HIST_N, bucketMs = HIST_BUCKET_MS) {
  const hist = Array.isArray(slot.history) ? slot.history.slice() : [];
  const lastAt = slot.histAt || 0;
  const bucket = Math.floor(nowMs / bucketMs);
  const lastBucket = lastAt ? Math.floor(lastAt / bucketMs) : null;
  if (lastBucket != null && bucket === lastBucket && hist.length) {
    hist[hist.length - 1] = worseStatus(hist[hist.length - 1], mark);
  } else if (lastBucket != null && bucket > lastBucket) {
    let gap = Math.min(bucket - lastBucket - 1, n);
    while (gap > 0) {
      hist.push("gap");
      gap -= 1;
    }
    hist.push(mark);
  } else {
    hist.push(mark);
  }
  while (hist.length > n) hist.shift();
  while (hist.length < n) hist.unshift("ok");
  slot.history = hist.slice(-n);
  slot.histAt = nowMs;
  return slot;
}

/**
 * One CPU sample per minute, 60 points = last hour. Same-minute updates keep the max.
 * Skipped minutes get null (gap). slot: { cpu_series, cpuAt }
 */
export function applyCpuMinute(slot, cpu, nowMs, n = CPU_N, bucketMs = CPU_BUCKET_MS) {
  const series = Array.isArray(slot.cpu_series) ? slot.cpu_series.slice() : [];
  const lastAt = slot.cpuAt || 0;
  const bucket = Math.floor(nowMs / bucketMs);
  const lastBucket = lastAt ? Math.floor(lastAt / bucketMs) : null;
  const v = cpu == null ? null : (Number(cpu) || 0);
  if (lastBucket != null && bucket === lastBucket && series.length) {
    const prev = series[series.length - 1];
    if (v == null) {
      /* keep prev */
    } else {
      series[series.length - 1] = prev == null ? v : Math.max(prev, v);
    }
  } else if (lastBucket != null && bucket > lastBucket) {
    let gap = Math.min(bucket - lastBucket - 1, n);
    while (gap > 0) {
      series.push(null);
      gap -= 1;
    }
    series.push(v);
  } else {
    series.push(v);
  }
  while (series.length > n) series.shift();
  while (series.length < n) series.unshift(series[0] ?? 0);
  slot.cpu_series = series.slice(-n);
  slot.cpuAt = nowMs;
  return slot;
}

export function migrateOpsHistory(state) {
  if (!state["bu Mac"]) return state;
  state.thisComputer = { ...state["bu Mac"], ...state.thisComputer, history: state.thisComputer?.history ?? state["bu Mac"].history, cpu_series: state.thisComputer?.cpu_series ?? state["bu Mac"].cpu_series };
  delete state["bu Mac"];
  return state;
}

/** True when the last update check is missing or at least one gap old.
 * shortcut: 10 min early still counts as due, so a check slower than a few seconds does not wait another 6 h.
 */
export function updateDue(lastAt, now, gap = 6 * 3600e3) {
  if (typeof lastAt !== "number" || !Number.isFinite(lastAt)) return true;
  return now - lastAt >= gap - 10 * 60e3;
}
// </pure>

function fmtUptime(s) {
  if (s == null || s < 0) return "—";
  const d = Math.floor(s / 86400), h = Math.floor((s % 86400) / 3600);
  if (d > 0) return t("ops.days", { n: d, unit: t("units.day") });
  if (h > 0) return `${h} ${t("units.hour")}`;
  return `${Math.floor(s / 60)} ${t("units.minute")}`;
}

function loadOpsState() {
  try {
    const state = JSON.parse(localStorage.getItem(OPS_KEY) || "{}") || {};
    if (state["bu Mac"]) { migrateOpsHistory(state); localStorage.setItem(OPS_KEY, JSON.stringify(state)); }
    return state;
  } catch {
    return {};
  }
}

function saveOpsState(st) {
  try { localStorage.setItem(OPS_KEY, JSON.stringify(st)); } catch {}
}

function loadLastOkAt() {
  try {
    return parseLastOkAt(localStorage.getItem(LAST_OK_KEY));
  } catch {
    return {};
  }
}

function saveLastOkAt(map) {
  try { localStorage.setItem(LAST_OK_KEY, JSON.stringify(map)); } catch {}
}

const localSpaces = () => (spaces() || []).filter((s) => s.machine == null);

function liveSpaceFolders(list = spaces() || []) {
  const allPanes = panes() || [];
  return list.map((s) => {
    const tabIds = new Set((s.tabs || []).map((t) => t.id));
    const folders = [];
    const seen = new Set();
    for (const p of allPanes) {
      if (!p?.cwd || !tabIds.has(p.tab)) continue;
      const c = String(p.cwd);
      if (seen.has(c)) continue;
      seen.add(c);
      folders.push(c);
    }
    return { name: s.name, folders };
  });
}

export default class Data {
  init(_props, cx) {
    if (checking()) return;
    this.queue = [];
    this.busy = false;
    this.lastOkAt = loadLastOkAt();
    this.range = shared("hq.range") || "7d";
    this.visible = window()?.visible !== false;
    for (const job of JOBS) {
      cx.timer.every(job.every, (cx2) => this.enqueue(job, cx2));
    }
    for (const job of JOBS) {
      this.enqueue(job, cx);
    }
    // Also while the window is hidden: agents work and wait then too, and agents() runs no program.
    cx.timer.every(SAMPLE_MS, () => this.sampleWaits());
    const facts = (cx) => cx.spawn(() => this.readFacts());
    facts(cx); cx.timer.every(60e3, facts);
    cx.timer.every(2000, (cx2) => {
      const visible = window()?.visible !== false;
      if (visible && !this.visible) for (const job of JOBS) this.enqueue(job, cx2);
      this.visible = visible;
      const r = shared("hq.range") || "7d";
      if (r !== this.range) {
        this.range = r;
        this.enqueue(JOBS.find((j) => j.key === "tokens"), cx2);
      }
    });
  }

  sampleWaits() {
    if (shared("hq.demo") === true) return;
    const local = new Set(localSpaces().map((s) => s.id));
    setShared("hq.waits", recordWaits(shared("hq.waits"), (agents() || []).filter((a) => local.has(a.space)), Date.now()));
  }

  publish(key, value) {
    if (shared("hq.demo") === true) return;
    const prev = shared(key);
    const now = Date.now();
    this.lastOkAt = this.lastOkAt || {};
    const decision = publishDecision(prev, value, this.lastOkAt[key], now, HOLD_MS);
    this.lastOkAt = withTouchOk(this.lastOkAt, key, decision.touchOk, now);
    if (decision.touchOk) saveLastOkAt(this.lastOkAt);
    // These two show their age: an unchanged read is still a new one.
    const aged = decision.touchOk && (key === "hq.today" || key === "hq.orbit");
    if (!decision.write && !aged) return;
    setShared(key, value);
  }

  enqueue(job, cx) {
    if (!job) return;
    // Window show and reload enqueue every job; ls-remote stays on the 6 h gap.
    if (job.key === "update" && !updateDue(shared("hq.updateAt"), Date.now(), job.every)) return;
    // The projects read is heavy: a window show only repeats it when it is due or found nothing yet.
    if (job.key === "projects" && !this.projectsLate && shared("hq.projects")?.projects?.length && !updateDue(this.lastOkAt["hq.projects"], Date.now(), job.every)) return;
    if (this.queue.some((j) => j.key === job.key)) return;
    this.queue.push(job);
    this.pump(cx);
  }

  pump(cx) {
    if (this.busy) return;
    const job = this.queue.shift();
    if (!job) return;
    this.busy = true;
    cx.spawn(async (cx2) => {
      try {
        if (window()?.visible === false) return;
        if (shared("hq.demo") === true) return;
        if (job.key === "ops") await this.collectOps(cx2);
        else if (job.key === "opsJobs") await this.collectOpsJobs();
        else if (job.key === "tokens") await this.collectTokens(cx2, job);
        else await this.collectScript(cx2, job);
      } catch (e) {
        this.publish(`hq.${job.key}`, { at: Date.now(), error: String(e?.message || e) });
      } finally {
        this.busy = false;
        this.pump(cx2);
      }
    });
  }

  // The limits' history and the banked resets: early resets seen, credits lapsed, one warning before that.
  trackLimits(quota) {
    if (shared("hq.demo") === true) return;
    const log = parseLog(shared("hq.quotaLog")), credits = parseCredits(shared("hq.resetCredits"));
    const next = sweepCredits(credits, logQuota(log, quota), Date.now());
    if (next.log !== log) setShared("hq.quotaLog", next.log);
    if (next.credits !== credits) setShared("hq.resetCredits", next.credits);
    if (next.warn.length) notify({ title: t("credits.soon"), body: next.warn.map((c) => `${providerName(c.provider)}: ${t("credits.until", { date: dateText(c.expires), n: Math.ceil((c.expires - Date.now()) / 864e5) })}`).join("\n"), level: "warning" });
  }

  // Backups, certificates and the like, measured by whoever keeps the servers and left in this file (docs/CONTRACT.md).
  async readFacts() {
    if (shared("hq.demo") === true || window()?.visible === false) return;
    const facts = parseFacts(await readTextFile(`${appHome()}/hq-facts.json`).catch(() => null));
    if (JSON.stringify(facts) !== JSON.stringify(shared("hq.facts") ?? [])) setShared("hq.facts", facts);
  }

  helper(name) {
    return `${appHome()}/mods/hq/helpers/${name}`;
  }

  async collectScript(cx, job) {
    const r = await exec("python3", ["-I", this.helper(job.script), ...(job.args?.() ?? [])], { timeout: job.timeout });
    const raw = (r.stdout || "").trim();
    let data;
    try { data = JSON.parse(raw.split("\n").filter(Boolean).pop()); }
    catch { this.publish(`hq.${job.key}`, { at: Date.now(), error: r.stderr?.trim() || "bad json" }); return; }
    if (data?.error) {
      this.publish(`hq.${job.key}`, { at: Date.now(), error: data.error });
      // shortcut: stamp sits 30 min before the gap; the 10 min early window makes the retry about 20 min, not every show.
      if (job.key === "update") setShared("hq.updateAt", Date.now() - job.every + 30 * 60e3);
      return;
    }
    if (job.key === "projects") { const kept = keepProjects(shared("hq.projects"), data); this.projectsLate = kept.late; data = kept.value; }
    this.publish(`hq.${job.key}`, data);
    if (job.key === "quota") this.trackLimits(data);
    if (job.key === "update") setShared("hq.updateAt", Date.now());
  }

  async collectTokens(cx, job) {
    const range = shared("hq.range") || "7d";
    const spaceList = liveSpaceFolders();
    const weekly = weeklyWindows(shared("hq.quota"));
    const args = ["-I", this.helper(job.script), range, JSON.stringify(spaceList), JSON.stringify(weekly)];
    const r = await exec("python3", args, { timeout: job.timeout });
    const raw = (r.stdout || "").trim();
    let data;
    try { data = JSON.parse(raw.split("\n").filter(Boolean).pop()); }
    catch { this.publish("hq.tokens", { at: Date.now(), error: r.stderr?.trim() || "bad json" }); return; }
    if (data?.error) { this.publish("hq.tokens", { at: Date.now(), error: data.error }); return; }
    this.publish("hq.tokens", data);
  }

  async collectOps(cx) {
    const at = Date.now();
    const st = loadOpsState();
    st.machines = st.machines || {};
    const list = [];
    const alerts = [];
    const localSnap = await this.runOpsLocal();
    const localName = "thisComputer";
    this.mergeMachine(st, list, alerts, localName, "local", null, localSnap, at);

    for (const m of machines() || []) {
      if (m.name == null) continue;
      const snap = await this.runOpsRemote(m.name);
      const role = m.layout === "ready" ? "sshConnected" : "sshClosed";
      this.mergeMachine(st, list, alerts, m.name, role, m.name, snap, at);
    }

    saveOpsState(st);
    const currentOps = shared("hq.ops");
    this.publish("hq.ops", {
      at,
      machines: list,
      alerts,
      ...(currentOps?.jobs === undefined ? {} : { jobs: currentOps.jobs }),
    });
  }

  async collectOpsJobs() {
    try {
      const r = await exec("python3", ["-I", this.helper("ops.py"), "jobs"], { timeout: 12000 });
      const out = JSON.parse((r.stdout || "").trim().split("\n").filter(Boolean).pop());
      if (out?.error) return;
      const jobs = Array.isArray(out) ? out : out?.jobs; // { jobs: [...] }; a bare list from an older helper too
      if (!Array.isArray(jobs)) return;
      this.publish("hq.ops", { ...(shared("hq.ops") || {}), jobs });
    } catch {
      // Keep the last successful schedule and timestamp.
    }
  }

  async runOpsLocal() {
    try {
      const r = await exec("python3", ["-I", this.helper("ops.py")], { timeout: 30000 });
      return JSON.parse((r.stdout || "").trim().split("\n").filter(Boolean).pop());
    } catch {
      return { error: "ops failed" };
    }
  }

  async runOpsRemote(machine) {
    try {
      const text = await readTextFile(this.helper("ops.py"));
      if (!text) return { error: "no script" };
      const r = await exec("python3", ["-I", "-c", text], { on: machine, timeout: 45000 });
      return JSON.parse((r.stdout || "").trim().split("\n").filter(Boolean).pop());
    } catch (e) {
      return { error: String(e?.message || e || "unreachable") };
    }
  }

  mergeMachine(st, list, alerts, name, role, machineId, snap, nowMs) {
    const online = !!(snap && snap.error == null);
    const slot = st.machines[name] || { history: [], cpu_series: [] };
    const mark = markFor(snap);
    if (mark === "down") {
      alerts.push({ machine: name, level: "warn", code: "machineUnreachable" });
    } else {
      if ((snap.disk ?? 0) > 80) {
        alerts.push({ machine: name, level: "warn", code: "diskThreshold", value: snap.disk, threshold: 80 });
      }
      if ((snap.mem ?? 0) > 90) {
        alerts.push({ machine: name, level: "warn", code: "memoryThreshold", value: snap.mem, threshold: 90 });
      }
    }
    applyHistSlice(slot, mark, nowMs);
    applyCpuMinute(slot, online ? snap.cpu : null, nowMs);
    st.machines[name] = slot;

    const agentN = this.countOnMachine(machineId, "agent");
    const termN = this.countOnMachine(machineId, "term");
    const loadStr = String(snap?.load ?? "—").replace(".", ",");
    const factsOut = online
      ? (machineId == null
          ? [["load", loadStr], ["uptime", fmtUptime(snap.uptime_s)], ["agents", String(agentN)], ["terminals", String(termN)]]
          : [["load", loadStr], ["uptime", fmtUptime(snap.uptime_s)], ["agents", String(agentN)]])
      : [["status", "offline"]];

    list.push({
      name,
      role,
      online: !!online,
      cpu: online ? snap.cpu : null,
      mem: online ? snap.mem : null,
      disk: online ? snap.disk : null,
      cpu_series: slot.cpu_series,
      facts: factsOut,
      history: slot.history,
    });
  }

  countOnMachine(machineId, kind) {
    const spaceIds = new Set(
      (spaces() || []).filter((s) => (s.machine ?? null) === (machineId ?? null)).map((s) => s.id),
    );
    if (kind === "agent") return (agents() || []).filter((a) => spaceIds.has(a.space)).length;
    return (terminals() || []).filter((t) => {
      const sp = t.space ?? t.space_id;
      return sp != null ? spaceIds.has(sp) : machineId == null;
    }).length;
  }

  render() {
    return div();
  }
}
