// OPS board: machines, 24h strips, duty roster, scheduled jobs.

import { div } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { orgSources } from "./org.js";
import { P, live, data, empty, page, card, headline, heat, pct, STATUS, swatch, cap } from "./kit.js";
import { plot, area, line, grid, ring } from "./charts.js";
import { pickAlert } from "./panels.js";
import { metricValue, cpuSegments, alertMessage, scheduledJobsEmpty, scheduledJobsLoading } from "./opsview.js";
import { t } from "./i18n/index.js";

const JOB_COLORS = live(["blue", "mauve", "yellow", "teal"]);
const HIST = live({ ok: "green", warn: "yellow", down: "red", gap: "line" });
const FACT_KEYS = { load: "load", "yük": "load", uptime: "uptime", "çalışma süresi": "uptime", agents: "agents", ajan: "agents", terminals: "terminals", terminal: "terminals", status: "status", durum: "status" };

function ringLabeled(value, label) {
  const v = metricValue(value);
  return v_flex().items_center().gap(2).flex_none()
    .child(div().relative().w(70).h(70)
      .child(ring(v ?? 0, heat(v ?? 0), { size: 70 }))
      .child(div().absolute().inset_0().flex().items_center().justify_center()
        .font_semibold().text_size(13).text_color(P.fg).child(v == null ? "—" : pct(Math.round(v)))))
    .child(div().text_size(10).text_color(P.dim).child(label === "Bellek" ? t("ops.memory") : label));
}

function cpuChart(series) {
  const vals = series ?? [];
  const n = vals.length;
  if (n < 2 || vals.every((v) => v == null)) return div().h(90).text_color(P.dim).child(t("ops.noCpuData"));
  const segments = cpuSegments(vals);
  return v_flex().gap(4)
    .child(cap(t("ops.cpuLastHour")))
    .child(plot(90, ...grid([0.5]), ...segments.flatMap((s) => [area(s, P.blue, { opacity: 0.25 }), line(s, P.blue, { width: 1.6 })])));
}

function machineCard(m) {
  const online = !!m.online;
  const body = v_flex().gap(8)
    .child(h_flex().gap(14).items_center()
      .child(div().flex_1().min_w(0).child(cpuChart(m.cpu_series)))
      .child(h_flex().gap(8)
        .child(ringLabeled(m.cpu, t("ops.cpu")))
        .child(ringLabeled(m.mem, t("ops.memory")))
        .child(ringLabeled(m.disk, t("ops.disk")))))
    .child(h_flex().flex_wrap().gap(14).children(
      (m.facts ?? []).map(([k, v]) =>
        h_flex().gap(6).text_color(P.mut)
          .child(div().child(FACT_KEYS[k] ? t(`ops.fact.${FACT_KEYS[k]}`) : k))
          .child(div().font_semibold().text_color(P.fg).child(k === "status" && (v === "offline" || v === "erişilemez") ? t("ops.unreachable") : k === "uptime" || k === "çalışma süresi" ? String(v).replace(/^(\d+) gün$/, (_, n) => t("ops.days", { n, unit: t("units.day") })) : String(v)))),
    ));
  const right = online ? (m.role === "local" || m.role === "yerel" ? t("ops.local") : m.role === "sshConnected" || m.role === "ssh · bağlı" ? t("ops.sshConnected") : m.role === "sshClosed" || m.role === "ssh · kapalı" ? t("ops.sshClosed") : m.role) : t("ops.unreachable");
  return card(m.name === "thisComputer" || m.name === "bu Mac" ? t("status.thisComputer") : m.name, right, body).flex_1().min_w(280).when(!online, (el) => el.opacity(0.45));
}

function strip(cells, colorOf) {
  return h_flex().gap(2).children(
    (cells ?? []).map((c, i) => div().flex_1().h(18).bg(colorOf(c, i)).opacity(0.8)),
  );
}

function uptimeCard(machines) {
  const histColor = (h) => HIST[h] ?? P.green;
  const rows = (machines ?? []).map((m) =>
    h_flex().gap(10).items_center().mb(6)
      .child(div().w(96).flex_none().child(m.name === "thisComputer" || m.name === "bu Mac" ? t("status.thisComputer") : m.name))
      .child(div().flex_1().min_w(0).child(strip(m.history ?? Array(48).fill("ok"), histColor))));
  const ticks = h_flex().justify_between().ml(106).text_size(10).text_color(P.dim)
    .children([t("ops.24hAgo"), "18", "12", "6", t("ops.now")].map((t) => div().child(t)));
  const legend = h_flex().flex_wrap().gap(14).mt(8).text_size(11).text_color(P.mut).children(
    [[t("ops.healthy"), P.green], [t("ops.warning"), P.yellow], [t("ops.outage"), P.red]].map(([l, c]) =>
      h_flex().gap(6).items_center().child(swatch(c)).child(l)),
  );
  return v_flex().children([...rows, ticks, legend]);
}

function dutyRows(list) {
  if (!list.length) return div().text_color(P.dim).child(t("ops.noDutyAgents"));
  return v_flex().gap(8).children(list.map((a) =>
    h_flex().gap(10).items_center()
      .child(div().w(8).h(8).flex_none().bg(STATUS[a.status] ?? P.line2))
      .child(div().text_color(P.mut).w(110).flex_none().truncate().child(a.tab_name || a.pane_name || "—"))
      .child(div().flex_1().min_w(0).child(a.title || a.app || a.address))
      .child(div().text_size(10).text_color(P.dim).child(a.status ? t(`status.${a.status}`) : a.status))));
}

function schedule(jobs) {
  if (scheduledJobsLoading(jobs)) return div().text_color(P.dim).child(t("ops.jobsLoading"));
  if (scheduledJobsEmpty(jobs)) return div().text_color(P.dim).child(t("ops.noScheduledJobs"));
  const flags = (jobs ?? []).flatMap((j, i) => {
    const color = JOB_COLORS[i % JOB_COLORS.length];
    if (j.interval_hours > 0) return Array.from({ length: Math.floor(24 / j.interval_hours) }, (_, n) => {
      const left = Math.min(100, (n * j.interval_hours / 24) * 100);
      return v_flex().absolute().bottom(0).left(`${left}%`).child(div().bg(color).text_color(P.bg).px(7).text_size(11).child(n === 0 ? `${j.name} · every ${j.interval_hours}h` : "")).child(div().w(2).h(14).bg(color));
    });
    const left = Math.max(0, Math.min(100, ((j.in_hours ?? 0) / 24) * 100));
    return [v_flex().absolute().bottom(0).left(`${left}%`)
      .child(div().bg(color).text_color(P.bg).px(7).text_size(11).child(j.name))
      .child(div().w(2).h(i % 2 ? 14 : 34).bg(color))];
  });
  return v_flex().gap(4)
    .child(div().relative().h(64).w_full().border_b(2).border_color(P.line2).children(flags))
    .child(h_flex().justify_between().text_size(10).text_color(P.dim)
      .children([t("ops.now"), ...[6, 12, 18, 24].map((n) => t("ops.hourOffset", { n }))].map((t) => div().child(t))));
}

function machinesHeadline(machines, duty) {
  const up = (machines ?? []).filter((m) => m.online).length;
  const downed = (machines ?? []).some((m) => (m.history ?? []).includes("down"));
  const n = duty.length;
  const idle = duty.filter((a) => a.status === "idle").length;
  const sub = n === 0 ? t(downed ? "ops.outageNoDuty" : "ops.okNoDuty")
      : idle === n ? t(downed ? "ops.outageDutyIdle" : "ops.okDutyIdle", { n, all: n === 2 ? t("ops.both") : t("ops.all"), agents: t("ops.agentsOnDuty", { n }) })
      : t(downed ? "ops.outageDuty" : "ops.okDuty", { n, agents: t("ops.agentsOnDuty", { n }) });
  return { title: t("ops.machinesOnline", { n: up }), sub };
}

function alertHead(alerts) {
  const a = pickAlert(alerts);
  if (!a) return { color: P.green, title: t("ops.noAlerts"), sub: t("ops.noThresholds") };
  const text = alertMessage(a, t);
  const title = text?.endsWith(".") ? text : `${text}.`;
  return {
    color: a.level === "down" ? P.red : P.yellow,
    title: a.machine ? `${a.machine === "thisComputer" || a.machine === "bu Mac" ? t("status.thisComputer") : a.machine}: ${title}` : title,
    sub: a.detail ?? (alerts.length > 1 ? t("ops.alertCount", { n: alerts.length }) : t("ops.noMoreAlerts")),
  };
}

export default class Ops {
  render() {
    const d = data("hq.ops");
    if (d == null || d.error) return page(empty(d?.error ? `${t("nav.ops")}: ${d.error}` : t("ops.noData")));

    let duty = [];
    try { duty = orgSources().agents.filter((a) => a.space_name === "Ops"); } catch { duty = []; }

    const mh = machinesHeadline(d.machines, duty);
    const ah = alertHead(d.alerts);

    return page(
      h_flex().gap(16).children([
        headline(P.green, mh.title, mh.sub),
        headline(ah.color, ah.title, ah.sub),
      ]),
      h_flex().gap(12).flex_wrap().children((d.machines ?? []).map(machineCard)),
      h_flex().gap(12).items_start().children([
        card(t("ops.last24Hours"), cap(t("ops.eachCell30Minutes"), P.mut), uptimeCard(d.machines)).flex_1().min_w(0),
        card(t("ops.duty"), null, dutyRows(duty)).flex_1().min_w(0),
      ]),
      card(t("ops.scheduledJobs"), cap(t("ops.next24Hours"), P.mut), schedule(d.jobs)),
      div().text_size(11).text_color(P.dim).child(t("ops.machineSource")),
    );
  }
}
