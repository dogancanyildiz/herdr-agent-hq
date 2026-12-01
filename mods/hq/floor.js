// ŞİRKET: shared pixel office + Hire popup for vacant desks.

import { div } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import {
  spaces, agents, terminals, run, exec, hc, knownAgents, openOverlay, closeOverlay,
  props, checking, settings, appHome, readTextFile, shared,
} from "herdr";
import { P, STATUS, heat, num, pct, data, page, bar, cap, weeklyOf } from "./kit.js";
import { bindOrg, org, orgSources } from "./org.js";
import { show } from "./nav.js";
import { speciesOf, mood, duckMood, duckWidth } from "./pets.js";
import { floorWaitMs } from "./floor-wait.js";
import { openAgentMenu } from "./agentmenu.js";
import { t, lang } from "./i18n/index.js";

const roleKey = { lead: "lead", review: "review", helper: "helper", monitor: "monitor", break: "break", agent: "agent", generalLead: "generalLead", onCall: "onCall", Frontend: "frontend", Backend: "backend", DevOps: "devops", Test: "test", Docs: "docs" };
const roleLabel = (role) => roleKey[role] ? t(`org.role.${roleKey[role]}`) : role;

bindOrg({ spaces, agents, terminals, appHome, readTextFile, shared });

const BUB = { working: "…", blocked: "!", done: "✓", idle: "z" };
const PET_H = 36;

const rect = (x, y, w, h, c, extra = (el) => el) =>
  extra(div().absolute().left(x).top(y).w(w).h(h).bg(c));

function zoneSpan(zone) {
  const n = zone.seats.length;
  if (zone.kind !== "project") return 4; // departments and shared rooms: desks wrap inside
  if (n <= 2) return 4;
  if (n <= 7) return 8;
  return 12;
}

function mixBg(color) {
  return color.length === 7 ? color + "22" : color;
}
function mixBorder(color) {
  return color.length === 7 ? color + "8c" : color;
}

// "↔ <newest partner>" (+N more); pulses while the receiver is still working on it.
function peerBadge(peers, w) {
  const more = peers.length > 1 ? ` +${peers.length - 1}` : "";
  // Full name, never cut: it may run past the desk to the right, above the neighbours.
  let el = div().absolute().left(Math.round(w * 0.35)).top(0).flex_none().whitespace_nowrap().bg(P.teal).text_color(P.bg)
    .px(4).py(2).text_size(9).child(`↔ ${peers[0].name}${more}`);
  if (peers.some((p) => p.active)) el = el.loop("opacity", { from: 0.5, to: 1, period: 1400, easing: "ease-in-out" });
  return el;
}

function bubble(status) {
  const bg = status === "blocked" ? P.yellow : status === "done" ? P.green : "#d9d7ce";
  let el = div().absolute().left(8).top(0).bg(bg).text_color("#0b0e14").font_semibold().text_size(10)
    .px(5).h(15).flex().items_center().child(BUB[status] ?? "·");
  if (status === "blocked") el = el.loop("opacity", { from: 0.35, to: 1, period: 1000, easing: "linear" });
  return el;
}

function crown() {
  // Pixel crown (yellow blocks) over the lead.
  return div().absolute().left(17).top(14).w(14).h(6).children([
    rect(0, 4, 14, 2, P.yellow),
    rect(0, 0, 3, 4, P.yellow),
    rect(6, 0, 3, 4, P.yellow),
    rect(11, 0, 3, 4, P.yellow),
  ]);
}

function monitor(status, vacant) {
  const border = vacant ? P.line2 : "#8a9199";
  const line = STATUS[status] ?? P.line2;
  const lines = [3, 8, 13].map((top, i) => {
    let el = div().absolute().left(3).top(top).h(2).w([18, 12, 21][i]).bg(line);
    if (status === "working" && !vacant) {
      el = el.loop("opacity", { from: 0.25, to: 1, period: 1200, easing: "linear" });
    }
    return el;
  });
  return div().absolute().left(54).top(22).w(36).h(26).bg("#0b0e14").border(4).border_color(border)
    .children(lines)
    .child(div().absolute().left(10).top(22).w(8).h(6).bg(border));
}

function desk() {
  return div().absolute().left(38).top(54).w(60).h(8).bg("#b08968")
    .child(div().absolute().left(0).top(0).w_full().h(3).bg("#d4a57c"))
    .child(div().absolute().left(4).top(8).w(5).h(18).bg("#7f5f48"))
    .child(div().absolute().right(4).top(8).w(5).h(18).bg("#7f5f48"));
}

function chair() {
  return div().absolute().left(6).top(30).w(7).h(36).bg("#5a6673")
    .child(div().absolute().left(0).top(28).w(28).h(6).bg("#5a6673"));
}

function kids(n) {
  const count = Math.min(n, 4);
  return h_flex().absolute().left(40).top(66).gap(3).children(
    Array.from({ length: count }, () => div().w(7).h(9).bg(P.teal))
  );
}

function plate(role, name, { lead, vacant, stand } = {}) {
  return v_flex().absolute().left(0).right(0).top(stand ? 70 : 82).bg("#0b0e14")
    .border(1).border_color(lead ? P.yellow : P.line2)
    .when(vacant, (el) => el.border_dashed().text_color(P.dim))
    .items_center().px(2).py(1)
    .child(div().text_size(10).font_semibold().text_color(lead ? P.yellow : (vacant ? P.dim : P.fg))
      .child(String(roleLabel(role)).toLocaleUpperCase(lang() === "tr" ? "tr" : "en")))
    .child(div().text_size(10).text_color(P.mut).truncate().w_full().text_center()
      .child(vacant ? t("floor.hireAgent") : (name ?? "")));
}

function ctxBar(ctx) {
  if (ctx == null) return null;
  return div().absolute().left(0).right(0).top(118).h(4).bg("#000000aa")
    .child(div().h_full().w(`${Math.max(0, Math.min(100, ctx))}%`).bg(heat(ctx)));
}

function workstation(seat, zone, idx, peer, waits) {
  const agent = seat.agent;
  const vacant = !agent;
  const stand = !!seat.stand || zone.kind === "shared";
  const status = agent?.status ?? "idle";
  const w = stand ? 70 : 104;
  const h = stand ? 104 : 124;
  const id = vacant
    ? `ws-vacant-${zone.id}-${seat.role}-${idx}`
    : `ws-${agent.address}${stand ? "-stand" : ""}`;

  const pet = agent
    ? (() => {
        const sp = speciesOf(agent.app);
        const m = mood(status, waits.get(agent.address) ?? 0);
        const dw = duckWidth(PET_H);
        return div().absolute().left(stand ? 23 - dw * 0.15 : -8).top(stand ? 18 : 16)
          .w(dw).h(PET_H).overflow_hidden()
          .child(duckMood(m, PET_H, { species: sp }));
      })()
    : null;

  let root = div().id(id).relative().w(w).h(h).flex_none().cursor_pointer()
    .when(!stand, (el) => el.child(chair()).child(monitor(status, vacant)).child(desk()))
    .when(Boolean(agent), (el) => el.child(bubble(status)))
    .when(Boolean(agent && peer?.length), (el) => el.child(peerBadge(peer, w)))
    .when(Boolean(seat.lead && !stand), (el) => el.child(crown()))
    .when(Boolean(pet), (el) => el.child(pet))
    .when(Boolean(agent?.subs), (el) => el.child(kids(agent.subs)))
    .child(plate(seat.role, agent?.name, { lead: seat.lead, vacant, stand }))
    .when(!vacant && !stand && agent?.ctx != null, (el) => el.child(ctxBar(agent.ctx)));

  root = root
    .on_click(() => {
      if (vacant) {
        if (shared("hq.demo") === true) return;
        if (!zone.space) return;
        openOverlay({
          mod: "hq", kind: "popup", width: 280, height: 320,
          props: { role: "hire", space: zone.space, seat: seat.role },
        });
        return;
      }
      show("workview");
      if (shared("hq.demo") !== true) run("agent.focus", { terminal: agent.address });
    })
    .on_mouse_down("right", (_e, cx) => {
      if (vacant || !agent || shared("hq.demo") === true) return;
      cx.stop_propagation();
      // Prefer the pane rename over the program name (matches pane header ⇄).
      const live = orgSources().agents.find((a) => a.address === agent.address);
      openAgentMenu({ address: agent.address, name: live?.pane_name || agent.name });
    });

  return root;
}

function furn(kind) {
  if (kind === "couch") {
    return div().relative().flex_none().w(96).h(38).mb(28).bg("#7f6bb0")
      .child(div().absolute().left(0).top(0).w_full().h(14).bg("#9a86cc"))
      .child(div().absolute().left(0).top(0).w(8).h_full().bg("#6a5797"))
      .child(div().absolute().right(0).top(0).w(8).h_full().bg("#6a5797"));
  }
  if (kind === "cooler") {
    return div().relative().flex_none().w(22).h(54).mb(28).bg("#d9d7ce")
      .child(div().absolute().left(0).top(0).w_full().h(22).bg("#74c7ec"))
      .child(div().absolute().left(0).top(22).w_full().h(4).bg("#89dceb"));
  }
  if (kind === "coffee") {
    return div().relative().flex_none().w(34).h(46).mb(28).bg("#5a6673")
      .child(div().absolute().left(0).top(0).w_full().h(10).bg("#1b1f29"))
      .child(div().absolute().left(0).bottom(0).w_full().h(12).bg("#7f5f48"))
      .child(div().absolute().left(14).top(16).w(6).h(6).bg(P.red));
  }
  if (kind === "plant") {
    return div().relative().flex_none().w(26).h(44).mb(28)
      .child(div().w(26).h(26).bg(P.green))
      .child(div().absolute().left(5).top(26).w(16).h(18).bg("#b08968"));
  }
  if (kind === "table") {
    return div().relative().flex_none().w(120).h(38).mb(28)
      .child(div().w(120).h(14).bg("#b08968").child(div().w_full().h(4).bg("#d4a57c")))
      .child(div().absolute().left(12).top(14).w(6).h(24).bg("#7f5f48"))
      .child(div().absolute().right(12).top(14).w(6).h(24).bg("#7f5f48"));
  }
  return div();
}

function rack(r) {
  const led = r.level === "warn" || r.level === "hot" ? P.yellow : P.green;
  const rows = Array.from({ length: 6 }, (_, i) => {
    let el = div().w_full().h(6).mb(5).bg(P.line2)
      .child(div().w(6).h_full().bg(led));
    if (i % 2 === 1) el = el.loop("opacity", { from: 0.35, to: 1, period: 1600, easing: "linear" });
    return el;
  });
  return v_flex().w(76).flex_none().items_center()
    .child(v_flex().w(56).h(84).bg("#0b0e14").border(4).border_color("#5a6673").p(5).children(rows))
    .child(div().text_size(10).mt(3).child(r.name === "thisComputer" ? t("status.thisComputer") : r.name))
    .child(cap(r.note === "local" ? t("ops.local") : r.note || ""));
}

function paneWin(seed) {
  const buildings = [
    [8, 38], [30, 54], [78, 30],
  ].map(([left, height], i) => {
    const lit = div().absolute().left(left + 3).top(5).w(3).h(3).bg(P.yellow);
    return div().absolute().left(left).bottom(0).w(16).h(height).bg("#081120")
      .child(i === seed % 3 ? lit.loop("opacity", { from: 0.3, to: 1, period: 900 + i * 200, easing: "ease-in-out" }) : lit);
  });
  return div().relative().w(118).h(78).flex_none().border(5).border_color("#5a6673")
    .bg("#0f1e36").overflow_hidden()
    .child(div().absolute().left(57).top(0).bottom(0).w(4).bg("#5a6673"))
    .child(div().absolute().right(14).top(9).w(12).h(12).bg(P.yellow))
    .children(buildings);
}

function wall(counts, quota, rtk) {
  const weekly = (id) => weeklyOf(quota?.providers?.find((p) => p.id === id));
  const claude = weekly("claude");
  const codex = weekly("codex");
  const wb = (title, ...lines) =>
    v_flex().bg("#d9d7ce").text_color("#10141c").border(5).border_color("#5a6673").px(12).py(7)
      .text_size(11).flex_none()
      .child(div().font_semibold().border_b(2).border_color("#10141c33").mb(3).child(title))
      .children(lines);

  return h_flex().h(128).px(26).gap(26).items_center()
    .bg("#141821").border_b(8).border_color("#2d3640").relative()
    .child(div().absolute().left(0).right(0).bottom(0).h(10).bg("#1b1f29"))
    .child(paneWin(0))
    .child(wb(t("floor.today"),
      h_flex().gap(6).items_center().child(div().w(8).h(8).bg("#4a78d6")).child(t("floor.workingCount", { n: counts.working })),
      h_flex().gap(6).items_center().child(div().w(8).h(8).bg("#c99a1e")).child(t("floor.blockedCount", { n: counts.blocked })),
      h_flex().gap(6).items_center().child(div().w(8).h(8).bg("#3f9a54")).child(t("floor.doneIdleCount", { done: counts.done, idle: counts.idle })),
    ))
    .child(div().relative().w(34).h(34).flex_none().border(4).border_color(P.fg).bg("#0b0e14")
      .child(div().absolute().left(11).top(5).w(3).h(9).bg(P.fg))
      .child(div().absolute().left(14).top(11).w(9).h(3).bg(P.fg)))
    .child(v_flex().w(170).flex_none().border(5).border_color("#5a6673").bg("#0b0e14").px(10).py(7).gap(4)
      .child(cap(t("floor.claudeWeek")))
      .child(bar(claude?.used ?? 0, (claude?.used ?? 0) > 50 ? P.yellow : P.green, { h: 10 }))
      .child(cap(t("floor.codexWeek")))
      .child(bar(codex?.used ?? 0, P.green, { h: 10 })))
    .child(v_flex().w(54).h(66).flex_none().border(4).border_color("#7f6a55").bg(P.mauve)
      .items_center().justify_center().text_color("#0b0e14").font_semibold().text_size(10)
      .child(t("floor.ship")).child(t("floor.it")))
    .child(paneWin(1))
    .when(rtk?.summary?.total_saved != null, (el) => el.child(wb("rtk",
      div().child(t("floor.tokensTrimmed", { amount: num(rtk.summary.total_saved) })),
      div().child(t("floor.ratio", { value: pct(rtk.summary.avg_savings_pct, 1) })),
    )))
    .child(div().flex_1())
    .child(paneWin(2));
}

function zoneCard(zone, floorW, deptName, peers, waits) {
  const span = zoneSpan(zone);
  // Three 4-column units per row; the area has 22 px of side padding and 20 px gaps.
  const gap = 20, unit = Math.floor((floorW - 44 - 2 * gap) / 3) - 1;
  const width = Math.max(240, span === 12 ? floorW - 44 : span === 8 ? unit * 2 + gap : unit);
  const stations = [];

  if (zone.kind === "shared") {
    stations.push(furn("couch"));
    for (const [i, seat] of zone.seats.entries()) stations.push(workstation(seat, zone, i, peers.get(seat.agent?.address), waits));
    stations.push(furn("cooler"), furn("coffee"));
  } else if (zone.id === "meeting") {
    stations.push(furn("table"), furn("plant"));
    stations.push(v_flex().text_color(P.dim).self_center()
      .child(t("floor.meetingHeading"))
      .child(t("floor.meetingSubheading")));
  } else {
    for (const [i, seat] of zone.seats.entries()) stations.push(workstation(seat, zone, i, peers.get(seat.agent?.address), waits));
    for (const r of zone.racks ?? []) stations.push(rack(r));
    if (zone.kind === "dept" && zone.dept === "development") stations.push(furn("plant"));
  }

  const kindLabel = zone.kind === "dept" ? t("org.department") : zone.kind === "project" ? (deptName ? `${t("org.project")} · ${deptName}` : t("org.project")) : zone.kind === "shared" ? t("org.breakReview") : t("org.shared");
  const zoneName = zone.id === "dept:development" ? t("org.development") : zone.id === "dept:ops" ? t("org.ops") : zone.id === "shared" ? t("org.shared") : zone.id === "meeting" ? t("floor.meeting") : zone.name;
  const meta = zone.meta === "empty" ? t("org.empty") : zone.meta === "breakReview" ? t("org.breakReview")
    : zone.meta === "generalWork" ? t("org.generalWork") : zone.meta === "serverRoom" ? t("org.serverRoom")
      : typeof zone.meta === "string" && zone.meta.startsWith("remote:") ? `${t("org.remote")} · ${zone.meta.slice(7)}`
        : typeof zone.meta === "string" && zone.meta.startsWith("machines:") ? t("ops.machineCount", { n: zone.meta.slice(9) })
          : typeof zone.meta === "string" && zone.meta.startsWith("people:") ? t("org.people", { n: Number(zone.meta.slice(7)) }) : zone.meta || "";

  return div().relative().w(width).min_w(0).p(12).pt(22)
    .bg(mixBg(zone.color)).border(4).border_color(mixBorder(zone.color))
    .child(h_flex().absolute().left(12).top(-14).bg(zone.color).text_color("#0b0e14").px(9).py(3)
      .text_size(11).font_semibold().gap(6).items_center()
      .child(div().child(String(zoneName).toLocaleUpperCase(lang() === "tr" ? "tr" : "en")))
      .child(div().text_size(10).opacity(0.75).child(kindLabel)))
    .child(div().absolute().right(8).top(6).bg("#0b0e14").text_color(P.mut).px(7).py(1)
      .text_size(10).border(1).border_color(P.line2).child(meta))
    .child(h_flex().flex_wrap().gap_y(14).gap_x(12).items_end().children(stations.filter(Boolean)));
}

function needsBanner(needs) {
  if (!needs.length) return null;
  const first = needs[0];
  return h_flex().gap(10).items_center().border(1).border_color(P.yellow).bg("#ffb45412")
    .px(10).py(8).mb(12).flex_wrap()
    .child(div().font_semibold().text_color(P.yellow).child(t("org.waitingCount", { n: needs.length })))
    .child(div().text_color(P.mut).child(t("org.need", { space: first.space, role: roleLabel(first.role), who: first.who })))
    .child(div().flex_1())
    .child(div().id("needs-goto").border(1).border_color(P.line2).px(10).py(5).bg(P.raised).cursor_pointer()
      .hover((s) => s.border_color(P.blue))
      .on_click(() => { if (shared("hq.demo") === true) return; show("workview"); run("agent.focus", { terminal: first.address }); })
      .child(t("floor.goToTerminal")))
    .child(div().id("needs-peek").border(1).border_color(P.line2).px(10).py(5).bg(P.raised).cursor_pointer()
      .hover((s) => s.border_color(P.blue))
      .on_click(() => { if (shared("hq.demo") !== true) run("terminal.peek", { terminal: first.address }); })
      .child(t("floor.peek")));
}

export default class Floor {
  init() {
    this.floorW = 980;
    this.firstSeen = new Map();
  }

  render() {
    const model = org();
    const quota = data("hq.quota");
    const rtk = data("hq.rtk");
    const ops = data("hq.ops");

    // Enrich Ops racks with live ops facts when available.
    const zones = model.zones.map((z) => {
      if (z.id !== "dept:ops" || !ops?.machines?.length) return z;
      const racks = ops.machines.map((m) => ({
        name: m.name === "bu Mac" ? t("status.thisComputer") : m.name,
        note: m.facts?.find((f) => f[0] === "load" || f[0] === "yük") ? `${t("ops.fact.load")} ${m.facts.find((f) => f[0] === "load" || f[0] === "yük")[1]}` : (m.disk != null ? t("ops.diskValue", { value: m.disk }) : ""),
        level: m.disk > 80 ? "warn" : "ok",
      }));
      return { ...z, racks, meta: `machines:${racks.length}` };
    });

    const meeting = {
      id: "meeting", name: "meeting", kind: "shared", dept: "shared", color: P.teal,
      meta: "empty", space: null, seats: [], racks: [],
    };

    // The partner's project (space) tells agents apart; tab names are mostly "Claude Code". A pane name the
    // person gave wins. Newest link first.
    const sources = orgSources().agents;
    const live = new Map(sources.map((a) => [a.address, a.pane_name || a.space_name || a.tab_name || a.address]));
    const tabsById = new Map(spaces().flatMap((s) => s.tabs).map((tab) => [tab.id, tab]));
    const demo = shared("hq.demo") === true;
    const now = Date.now();
    const waits = new Map(sources.map((a) => {
      if (!this.firstSeen.has(a.address)) this.firstSeen.set(a.address, now);
      return [a.address, demo ? a.status_wait_ms ?? 0 : floorWaitMs(tabsById.get(a.tab)?.changed_at, now, this.firstSeen.get(a.address))];
    }));
    const peers = new Map();
    const add = (at, other, active) => {
      const list = peers.get(at) ?? [];
      list.push({ name: live.get(other) ?? other, active });
      peers.set(at, list);
    };
    for (const link of [...model.links].sort((a, b) => b.at - a.at)) {
      add(link.from, link.to, link.active);
      add(link.to, link.from, link.active);
    }

    return page(
      needsBanner(model.needs),
      div().id("floor-scene").overflow_x_scroll().child(
        v_flex().min_w(980).border(3).border_color("#07090d")
          .child(wall(model.counts, quota, rtk))
          .child(h_flex().id("floor-area").flex_wrap().items_start().gap_x(20).gap_y(30).p(30).px(22)
            .bg("#0f131a")
            .on_size_change((size, cx) => {
              const w = size?.width ? size.width / (Number(settings().zoom) || 1) : 0;
              if (w && Math.abs(w - this.floorW) > 2) { this.floorW = w; cx.notify(); }
            })
            .children([...zones, meeting].map((z) => zoneCard(z, this.floorW, z.kind === "project" ? model.departments.find((d) => d.id === z.dept)?.name : null, peers, waits))))
      ),
      div().text_color(P.dim).text_size(11).mt(10)
        .child(t("floor.description")),
    );
  }
}

export class Hire {
  init(p, cx) {
    const pr = props() ?? p ?? {};
    this.space = pr.space;
    this.seat = pr.seat ?? "Ajan";
    this.overlay = pr.overlay;
    this.list = [];
    this.busy = false;
    this.err = null;
    if (checking() || shared("hq.demo") === true) return;
    cx.spawn(async (cx) => {
      try {
        const all = await knownAgents();
        this.list = all.filter((a) => a.installed);
      } catch (e) {
        this.err = String(e?.message ?? e);
        this.list = [];
      }
      cx.notify();
    });
  }

  hire(agent, cx) {
    if (this.busy || !this.space || shared("hq.demo") === true) return;
    this.busy = true;
    cx.notify();
    cx.spawn(async (cx) => {
      try {
        const roleName = roleLabel(this.seat);
        const r = await exec("herdr-app", [
          "do", "tab.new",
          "--name", roleName,
          "--space", this.space,
          "--argv", JSON.stringify(agent.run),
          "--focus", "false",
        ]);
        const out = JSON.parse(String(r.stdout || "{}"));
        if (out.terminal) {
          const label = this.seat;
          await hc(["label", out.terminal, `org.role=${label}`]);
        }
        if (this.overlay) closeOverlay(this.overlay);
      } catch (e) {
        this.err = String(e?.message ?? e);
        this.busy = false;
        cx.notify();
      }
    });
  }

  render() {
    return v_flex().p(12).gap(8).bg(P.chrome).text_size(12).text_color(P.fg).min_w(240)
      .child(div().font_semibold().child(t("floor.hireTitle", { seat: roleLabel(this.seat) })))
      .when(Boolean(this.err), (el) => el.child(div().text_color(P.red).child(this.err)))
      .when(!this.list.length && !this.err, (el) => el.child(div().text_color(P.dim).child(checking() ? "…" : t("floor.noAgents"))))
      .children(this.list.map((a) =>
        div().id(`hire-${a.key}`).px(10).py(8).border(1).border_color(P.line).bg(P.raised).cursor_pointer()
          .hover((s) => s.border_color(P.blue))
          .on_click((_e, cx) => this.hire(a, cx))
          .child(a.name ?? a.key)))
      .child(div().id("hire-cancel").mt(4).text_color(P.mut).cursor_pointer()
        .on_click(() => { if (this.overlay) closeOverlay(this.overlay); })
      .child(t("common.cancel")));
  }
}
