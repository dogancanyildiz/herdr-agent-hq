// OPS board: machines with their last 24 hours, the next scheduled jobs, the agents on duty.
import { div } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { orgSources } from "./org.js";
import { roleLabel } from "./agentmenu.js";
import { shared, checking } from "herdr";
import { P, data, empty, pct, STATUS } from "./kit.js";
import { board, says, box, beside, line, strong, muted, meter } from "./panel.js";
import { pickAlert } from "./panels.js";
import { alertMessage, dayVerdict, factState, jobWhen, scheduledJobsEmpty, scheduledJobsLoading } from "./opsview.js";
import { measured } from "./measured.js";
import { span } from "./projects.js";
import { t } from "./i18n/index.js";

// Older snapshots carry Turkish names, roles and fact keys (docs/CONTRACT.md).
const ROLE = { local: "local", yerel: "local", sshConnected: "sshConnected", "ssh · bağlı": "sshConnected", sshClosed: "sshClosed", "ssh · kapalı": "sshClosed" };
const live = () => !checking() && shared("hq.demo") !== true;
const nameOf = (name) => (name === "thisComputer" || name === "bu Mac" ? t("status.thisComputer") : name);
const fact = (m, ...keys) => (m.facts ?? []).find(([k]) => keys.includes(k))?.[1];

function headline(d) {
  const machines = d.machines ?? [], alerts = d.alerts ?? [], alert = pickAlert(alerts);
  if (!machines.length && !alert) return says(t("ops.noMachines"));
  const down = machines.filter((m) => dayVerdict(m.history) === "outage").map((m) => nameOf(m.name)).join(", ");
  const state = t(down ? "ops.upOutage" : "ops.upNoOutage", { n: machines.filter((m) => m.online).length, names: down });
  if (!alert) return says(state, t("ops.noThresholds"));
  const text = alertMessage(alert, t);
  return says(`${alert.machine ? `${nameOf(alert.machine)}: ` : ""}${text}${text.endsWith(".") ? "" : "."}`, alerts.length > 1 ? `${state} ${t("ops.alertCount", { n: alerts.length })}` : state);
}

const gauge = (value, over) => (value == null ? muted("—") : h_flex().gap(10).items_center()
  .child(div().flex_1().min_w(0).child(meter(value, over ? P.yellow : P.blue)))
  .child(div().w(40).flex_none().child(strong(pct(Math.round(value)), over ? P.yellow : P.fg))));

function lastDay(history) {
  const verdict = dayVerdict(history);
  if (!verdict) return muted("—");
  const mark = { ok: P.green, warn: P.yellow, down: P.red, gap: P.line };
  const ink = { outage: P.red, warning: P.yellow, gap: P.mut, ok: P.green };
  return v_flex().gap(3)
    .child(h_flex().h(16).gap(2).children(history.map((h) => div().flex_1().h_full().rounded(1).opacity(0.75).bg(mark[h] ?? P.line))))
    .child(h_flex().justify_between().text_size(12).child(muted(t("ops.24hAgo"))).child(div().text_color(ink[verdict]).child(t(`ops.day.${verdict}`))).child(muted(t("ops.now"))));
}

function machineRow(m, alerts) {
  const over = (code) => alerts.some((a) => a.machine === m.name && a.code === code);
  const role = ROLE[m.role] ? t(`ops.${ROLE[m.role]}`) : m.role, uptime = fact(m, "uptime", "çalışma süresi");
  return line(
    { child: v_flex().child(strong(nameOf(m.name))).child(m.online ? muted([role, uptime && t("ops.uptime", { time: String(uptime).replace(/(\d+)\s*([dhm])\b/g, (_, n, u) => `${n} ${t(`units.${{ d: "day", h: "hour", m: "minute" }[u]}`)}`) })].filter(Boolean).join(" · ")) : div().text_color(P.red).child(t("ops.unreachable"))) },
    { child: gauge(m.cpu) }, { child: gauge(m.mem, over("memoryThreshold")) }, { child: gauge(m.disk, over("diskThreshold")) },
    { w: 240, child: lastDay(m.history) },
    { w: 50, right: true, child: fact(m, "agents", "ajan") ?? "—" });
}

const JOB_SOURCE = { cron: "cron", launchagent: "LaunchAgent", systemd: "systemd" };
function jobRows(jobs) {
  if (scheduledJobsLoading(jobs)) return [muted(t("ops.jobsLoading"))];
  if (scheduledJobsEmpty(jobs)) return [muted(t("ops.noScheduledJobs"))];
  return jobs.map((j) => { const [key, n] = jobWhen(j); return line({ w: 110, child: muted(t(key, { n })) }, { child: strong(j.name) }, { w: 100, right: true, child: muted(JOB_SOURCE[j.source] ?? j.source ?? "") }); });
}

function dutyRows() {
  let agents = [], terminals = [];
  try { ({ agents, terminals } = orgSources()); } catch { /* Herdr is still starting: nobody on duty yet */ }
  const duty = agents.filter((a) => a.space_name === "Ops");
  if (!duty.length) return [muted(t("ops.noDutyAgents"))];
  return duty.map((a) => {
    const role = terminals.find((x) => x.address === a.address)?.labels?.["org.role"];
    return line({ child: strong((role && roleLabel(role, t)) || a.pane_name || a.tab_name || "—") }, { child: a.app || a.title || a.address },
      { w: 80, right: true, child: div().text_color(!a.status || a.status === "idle" ? P.mut : STATUS[a.status] ?? P.mut).child(a.status ? t(`status.${a.status}`) : "—") });
  });
}

const FACT_ORDER = ["bad", "stale", "soon", "ok"];
function factRows(facts, now) {
  const ink = { bad: P.red, stale: P.yellow, soon: P.yellow, ok: P.mut };
  return facts.map((f) => ({ ...f, state: factState(f, now) })).sort((a, b) => FACT_ORDER.indexOf(a.state) - FACT_ORDER.indexOf(b.state)).map((f) => line(
    { child: strong(f.name) },
    { child: div().truncate().text_color(ink[f.state]).child([f.state === "bad" ? t("facts.bad") : f.expires != null ? t("facts.days", { n: Math.floor((f.expires - now) / 864e5) }) : t(f.kind === "backup" ? "facts.backupOk" : "facts.ok"), f.note].filter(Boolean).join(" · ")) },
    { w: 190, right: true, child: div().text_color(f.state === "stale" ? P.yellow : P.mut).child(t(f.state === "stale" ? "measured.stale" : "measured.ago", { time: span(now - f.at) })) }));
}

export default class Ops {
  render() {
    const d = data("hq.ops");
    if (d == null || d.error) return board(empty(d?.error ? `${t("nav.ops")}: ${d.error}` : t("ops.noData")));
    const machines = d.machines ?? [], facts = data("hq.facts") ?? [], now = live() ? Date.now() : d.at, fresh = measured(d.at, 30e3, now);
    return board(
      headline(d),
      box({ title: t("ops.machines"), right: fresh.el() }, ...(machines.length ? [
        line({ child: muted(t("ops.machine")) }, { child: muted(t("ops.cpu")) }, { child: muted(t("ops.memory")) }, { child: muted(t("ops.disk")) }, { w: 240, child: muted(t("ops.last24Hours")) }, { w: 50, right: true, child: muted(t("ops.agents")) }),
        ...machines.map((m) => machineRow(m, d.alerts ?? [])),
      ] : [muted(t("ops.noMachines"))])),
      facts.length > 0 && box({ title: t("facts.title") }, ...factRows(facts, now)),
      beside([1.35, 1],
        box({ title: t("ops.nextJobs"), right: t("ops.next24Hours") }, ...jobRows(d.jobs)),
        box({ title: t("ops.duty") }, ...dutyRows())),
    );
  }
}
