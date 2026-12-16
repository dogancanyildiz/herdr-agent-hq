// ŞİRKET: shared pixel office + Hire popup for vacant desks.

import { div } from "gpui-kit";
import { h_flex, v_flex, ScrollHandle } from "gpui-base";
import {
  spaces, agents, terminals, run, exec, hc, knownAgents, openOverlay, closeOverlay,
  props, checking, settings, appHome, readTextFile, shared, setShared,
} from "herdr";
import { P, STATUS, heat, num, pct, data, page, bar, cap, weeklyOf } from "./kit.js";
import { bindOrg, org, orgSources, naturalDept } from "./org.js";
import { departmentOrder, moveSpace, reorderProjects } from "./orgstore.js";
import { layoutFloor, zoneAt, dropDecision, CARD_TOP, GAP_X, GAP_Y } from "./floorlayout.js";
import { decorItem, meetingRoom } from "./decor.js";
import { show } from "./nav.js";
import { speciesOf, mood, duckMood, duckWidth } from "./pets.js";
import { floorWaitMs } from "./floor-wait.js";
import { openAgentMenu } from "./agentmenu.js";
import { openAsks } from "./asks.js";
import { t, lang } from "./i18n/index.js";

const roleKey = { more: "more", lead: "lead", review: "review", helper: "helper", monitor: "monitor", break: "break", agent: "agent", generalLead: "generalLead", onCall: "onCall", Frontend: "frontend", Backend: "backend", DevOps: "devops", Test: "test", Docs: "docs" };
const roleLabel = (role) => roleKey[role] ? t(`org.role.${roleKey[role]}`) : role;

bindOrg({ spaces, agents, terminals, appHome, readTextFile, shared });

const BUB = { working: "…", blocked: "!", done: "✓", idle: "z" };
const PET_H = 36;

const rect = (x, y, w, h, c, extra = (el) => el) =>
  extra(div().absolute().left(x).top(y).w(w).h(h).bg(c));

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
      .child(vacant ? t(role === "more" ? "floor.pickRole" : "floor.hireAgent") : (name ?? "")));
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
        // The "+" desk opens the same popup with a role choice first.
        openOverlay({
          mod: "hq", kind: "popup", width: 280, height: 320,
          props: seat.plus ? { role: "hire", space: zone.space, seat: null, roles: seat.suggest ?? [] } : { role: "hire", space: zone.space, seat: seat.role },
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

// A card: 4 px border in the zone colour over a light fill, a coloured title tab sticking out above its
// top-left, a meta tag top-right, desks inside. The drop target's card lights up while a project is dragged.
// Room cards keep space at the bottom for their decor, which the floor draws on top (layout.decorations).
function card(zone, rect, deptName, peers, waits, target) {
  const stations = [];
  for (const [i, seat] of zone.seats.entries()) stations.push(workstation(seat, zone, i, peers.get(seat.agent?.address), waits));
  for (const r of zone.racks ?? []) stations.push(rack(r));

  const kindLabel = zone.kind === "dept" ? t("org.department") : zone.kind === "project" ? (deptName ? `${t("org.project")} · ${deptName}` : t("org.project")) : zone.id === "shared" ? t("org.breakReview") : t("org.shared");
  const zoneName = zone.id === "dept:development" ? t("org.development") : zone.id === "dept:ops" ? t("org.ops") : zone.id === "shared" ? t("org.shared") : zone.id === "meeting" ? t("floor.meeting") : zone.name;
  const meta = zone.meta === "empty" ? t("org.empty") : zone.meta === "breakReview" ? t("org.breakReview")
    : zone.meta === "generalWork" ? t("org.generalWork") : zone.meta === "serverRoom" ? t("org.serverRoom")
      : typeof zone.meta === "string" && zone.meta.startsWith("remote:") ? `${t("org.remote")} · ${zone.meta.slice(7)}`
        : typeof zone.meta === "string" && zone.meta.startsWith("machines:") ? t("ops.machineCount", { n: zone.meta.slice(9) })
          : typeof zone.meta === "string" && zone.meta.startsWith("people:") ? t("org.people", { n: Number(zone.meta.slice(7)) }) : zone.meta || "";

  const { width: w, height: h } = rect;
  const upper = (s) => String(s).toLocaleUpperCase(lang() === "tr" ? "tr" : "en");
  const fill = zone.color.length === 7 ? zone.color + (target ? "44" : "22") : zone.color;
  return div().relative().w(w).h(h).bg(fill).border(4).border_color(target ? P.accent : mixBorder(zone.color))
    .child(h_flex().absolute().left(8).top(-14).max_w(w - 24).overflow_hidden().whitespace_nowrap()
      .bg(zone.color).text_color("#0b0e14").px(9).py(3).text_size(11).font_semibold().gap(6).items_center()
      .child(div().flex_none().child(upper(zoneName)))
      .child(div().min_w(0).truncate().text_size(10).opacity(0.75).child(kindLabel)))
    .when(Boolean(meta) && zone.id !== "meeting", (el) => el.child(div().absolute().right(6).top(4).max_w(Math.max(60, w / 2)).truncate()
      .bg("#0b0e14").text_color(P.mut).px(7).py(1).text_size(10).border(1).border_color(P.line2).child(meta)))
    .child(zone.id === "meeting"
      // Thin strip: long whiteboard on the wall, long table with chairs, a small plant at each end.
      ? div().absolute().left(4).top(4).child(meetingRoom(w - 16, h - 16, t("floor.meetingHeading"), t("floor.meetingSubheading")))
      // 4 px slack: at fractional zoom (0.7) rounding made an exact-width row wrap its last desk out of the room.
      : h_flex().absolute().left(12).top(CARD_TOP - 4).w(rect.perRow && zone.kind === "project" ? rect.perRow * 116 - 8 : w - 32).flex_wrap().gap_y(14).gap_x(12).items_end()
        .children(stations.filter(Boolean))
        .when(!stations.length, (el) => el.child(div().text_size(10).text_color(P.dim).child(t("org.empty")))));
}

function needsBanner(needs) {
  if (!needs.length) return null;
  const first = needs[0];
  return h_flex().gap(10).items_center().border(1).border_color(P.yellow).bg("#ffb45412")
    .px(10).py(8).mb(12).flex_wrap()
    .child(div().font_semibold().text_color(P.yellow).child(t("org.waitingCount", { n: needs.length })))
    .child(div().text_color(P.mut).child(t("org.need", { space: first.space, role: roleLabel(first.role), who: first.who })))
    .child(div().id("needs-all").text_color(P.yellow).cursor_pointer().hover((s) => s.text_color(P.fg))
      .on_click(() => openAsks()).child(t("asks.all")))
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
  init(_p, cx) {
    this.floorW = 980;
    this.firstSeen = new Map();
    this.drag = null;
    this.handle = cx?.focus_handle?.() ?? null; // keyboard for Esc while dragging
    this.scroll = ScrollHandle.new(); // the page's vertical scroll, so a drag survives scrolling
  }

  zoom() { return Number(settings()?.zoom) > 0 ? Number(settings().zoom) : 1; }

  // Drag a project card (pattern from hq-tabs): press, 4 px threshold, follow, drop on a department.
  // Floor coordinates come from window positions only: the press gives the floor's window origin (pointer
  // minus its offset inside the card minus the card's place), every move maps through it. Window
  // listeners' own `local_position` is not used: its box is not the floor area.
  // Scrolling the page while holding a card moves the floor under a still pointer: the page scroll handle's
  // change since the press is added back, on every move and again at release.
  startDrag(e, r, cx) {
    if (shared("hq.demo") === true || !e.local_position) return;
    cx.stop_propagation();
    const z = this.zoom(), ox = e.local_position.x / z, oy = e.local_position.y / z;
    this.drag = {
      id: r.id, ox, oy, sx: e.position.x, sy: e.position.y, moved: false, target: null,
      origin: { x: e.position.x / z - ox - r.x, y: e.position.y / z - oy - r.y }, scroll0: this.scrollY(),
    };
    this.handle?.focus();
  }

  moveDrag(e, cx) {
    const d = this.drag;
    if (!d) return;
    if (e.pressed_button !== "left") { this.drag = null; cx.notify(); return; }
    if (!d.moved && Math.hypot(e.position.x - d.sx, e.position.y - d.sy) < 4) return;
    d.moved = true;
    d.wx = e.position.x; d.wy = e.position.y;
    this.place(d);
    cx.notify();
  }

  scrollY() { return Number(this.scroll?.offset?.()?.y) || 0; }

  // Floor point under the pointer: window position → floor, plus how far the page scrolled since the press.
  place(d) {
    const z = this.zoom();
    d.px = d.wx / z - d.origin.x; d.py = d.wy / z - d.origin.y + (this.scrollY() - d.scroll0);
    d.target = zoneAt(this.layout, d.px, d.py);
    const project = this.layoutZones?.find((z) => z.id === d.id);
    d.drop = dropDecision({ project, target: d.target, layout: this.layout, demo: shared("hq.demo") === true, x: d.px, y: d.py });
  }

  endDrag(cx) {
    const d = this.drag;
    if (!d) return;
    this.drag = null;
    if (d.moved) this.place(d); // the page may have scrolled since the last move
    const project = this.layoutZones?.find((z) => z.id === d.id);
    const drop = d.moved ? d.drop : null;
    if (drop?.kind === "reorder") {
      // The column's cards as shown give the list, so projects never ordered before keep their place.
      const shown = this.layout.zones.filter((r) => r.kind === "project" && r.dept === drop.dept && r.space).map((r) => r.space);
      setShared("hq.org", reorderProjects(shared("hq.org"), drop.dept, project.space, drop.to, drop.place, shown));
    }
    const space = drop?.kind === "move" && spaces().find((s) => s.id === project.space);
    // The space's assignment moves the project; agents someone placed by hand (labels) stay where they are.
    if (space) setShared("hq.org", moveSpace(shared("hq.org"), space.id, drop.dept, naturalDept(space)));
    cx.notify();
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
    // Every department has a floor area, even an empty one just added with "+ department".
    const all = [...zones, ...model.departments.filter((d) => !zones.some((z) => z.id === `dept:${d.id}`)).map((d) => ({
      id: `dept:${d.id}`, name: d.name, kind: "dept", dept: d.id, color: d.color, meta: "empty", space: null, seats: [], racks: [],
    })), meeting];
    const layout = layoutFloor({ zones: all }, departmentOrder(shared("hq.org"), model), this.floorW);
    this.layout = layout;
    this.layoutZones = all;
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

    const byId = new Map(all.map((z) => [z.id, z]));
    const deptName = (z) => z.kind === "project" ? model.departments.find((d) => d.id === z.dept)?.name : null;
    const drag = this.drag;
    const heldRect = drag?.moved ? layout.zones.find((r) => r.id === drag.id) : null;

    return page(
      needsBanner(model.needs),
      div().id("floor-scene").overflow_x_scroll().on_size_change((size, cx) => {
        // The floor fills the scene minus its 3 px frame: columns wrap to fit, so it scrolls sideways only
        // below 320 px (last resort).
        const w = size?.width ? Math.max(320, size.width / this.zoom() - 6) : 0;
        if (w && Math.abs(w - this.floorW) > 2) { this.floorW = w; cx.notify(); }
      }).child(
        v_flex().min_w(0).border(3).border_color("#07090d")
          .child(wall(model.counts, quota, rtk))
          .child(div().id("floor-area").relative().w(this.floorW).h(layout.height).bg("#0f131a")
            .when(Boolean(this.handle), (el) => el.track_focus(this.handle))
            .on_key_down((e, cx) => { if (this.drag && (e.key === "escape" || e.keystroke === "escape")) { cx.stop_propagation(); this.drag = null; cx.notify(); } })
            .when(Boolean(drag?.moved), (el) => el.cursor_grabbing())
            .children(layout.zones.map((r) => {
              const z = byId.get(r.id);
              const held = drag?.moved && drag.id === r.id;
              return div().id(`floor-zone-${r.id}`).absolute().left(r.x).top(r.y).w(r.width).h(r.height)
                .when(z.kind === "project" && Boolean(z.space) && !demo, (el) => el.cursor_grab().on_mouse_down("left", (e, cx) => this.startDrag(e, r, cx)))
                .child(held
                  ? div().size_full().border(2).border_dashed().border_color(mixBorder(z.color))
                  : card(z, r, deptName(z), peers, waits, drag?.drop?.kind === "move" && drag.target === r.id));
            }))
            // Insertion marker: an accent bar in the gap before or after the card the dragged project lands by.
            .when(Boolean(drag?.moved && drag.drop?.kind === "reorder"), (el) => {
              const { rect: m, place, sideways } = drag.drop, after = place === "after";
              return el.child(sideways
                ? div().id("floor-insert").absolute().left(after ? m.x + m.width + GAP_X / 2 - 2 : m.x - GAP_X / 2 - 2).top(m.y).w(4).h(m.height).bg(P.accent)
                : div().id("floor-insert").absolute().left(m.x).top(after ? m.y + m.height + GAP_Y / 2 - 2 : m.y - GAP_Y / 2 - 2).w(m.width).h(4).bg(P.accent));
            })
            // Decor sits inside its room card (and the lounge strip), so it paints after the cards.
            .children(layout.decorations.map(decorItem))
            // The held card is drawn last so it rides over the others.
            .when(Boolean(heldRect), (el) => el.child(div().absolute().left(drag.px - drag.ox).top(drag.py - drag.oy).opacity(0.85)
              .child(card(byId.get(heldRect.id), heldRect, deptName(byId.get(heldRect.id)), peers, waits, false)))))
      ),
      div().text_color(P.dim).text_size(11).mt(10)
        .child(t("floor.description")),
    )
      // Drag listeners on the view's root, as hq-tabs does: they observe the whole window.
      .track_scroll(this.scroll)
      .on_window_mouse_move((e, cx) => this.moveDrag(e, cx))
      .on_window_mouse_up("left", (_e, cx) => this.endDrag(cx));
  }
}

export class Hire {
  init(p, cx) {
    const pr = props() ?? p ?? {};
    this.space = pr.space;
    this.roles = Array.isArray(pr.roles) ? pr.roles : null;
    this.seat = pr.seat ?? (this.roles ? null : "agent");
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
    if (!this.seat) {
      return v_flex().p(12).gap(8).bg(P.chrome).text_size(12).text_color(P.fg).min_w(240)
        .child(div().font_semibold().child(t("floor.hirePick")))
        .children((this.roles ?? []).map((r) =>
          div().id(`hire-role-${r}`).px(10).py(8).border(1).border_color(P.line).bg(P.raised).cursor_pointer()
            .hover((s) => s.border_color(P.blue))
            .on_click((_e, cx) => { this.seat = r; cx.notify(); })
            .child(roleLabel(r))))
        .child(div().id("hire-cancel").mt(4).text_color(P.mut).cursor_pointer()
          .on_click(() => { if (this.overlay) closeOverlay(this.overlay); })
          .child(t("common.cancel")));
    }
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
