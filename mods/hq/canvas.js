// CANVAS: every project is a frame, every terminal a card with its last lines; a click opens the real terminal.
// Places live in shared "hq.canvas". Terminal text stays in this object only: shared state is written to disk.
import { div, PathBuilder } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { agents, appHome, checking, hc, machines, panes, readTextFile, setShared, settings, shared, spaces, terminals, window } from "herdr";
import { P, STATUS, heat, ink, tint } from "./kit.js";
import { bindOrg, org, orgSources } from "./org.js";
import { canvasModel } from "./canvasmodel.js";
import { HEAD, SIZES, bounds, detail, fit, layout, parseStore, pinned, prune, resizeAll, resizeCard, tidy, upgraded, zoomAt } from "./canvaslayout.js";
import { openAgentMenu } from "./agentmenu.js";
import { cleanAsk } from "./asks.js";
import { openHire } from "./hire.js";
import { closeTerminal, goToTab, openTerminal } from "./termwin.js";
import { activeScreen } from "./nav.js";
import { FIXTURES } from "./fixtures.js";
import { t } from "./i18n/index.js";

bindOrg({ spaces, agents, terminals, appHome, readTextFile, shared });

const CLICK_PX = 4, DOUBLE_MS = 300, LINES = 40;
const READS = 8, READ_MS = 15000; // `hc read` at once; one that hangs longer is given up on
const ROLES = ["lead", "review", "helper", "monitor", "break", "agent", "generalLead", "onCall", "frontend", "backend", "devops", "test", "docs"];
const ZONE_NAMES = { "dept:development": "org.development", "dept:ops": "org.ops", shared: "org.shared" };
const demo = () => shared("hq.demo") === true;
const zoomOf = () => (Number(settings()?.zoom) > 0 ? Number(settings().zoom) : 1);
const font = (px, z) => Math.max(10, px * z);
const titleOf = (c) => (c.role ? (ROLES.includes(c.role) ? t(`org.role.${c.role}`) : c.role) : c.name);
const nameOf = (f) => (ZONE_NAMES[f.id] ? t(ZONE_NAMES[f.id]) : f.name);
const ago = (since) => {
  const m = Math.floor((Date.now() - since) / 60000);
  return m < 1 ? "" : m < 60 ? `${m}${t("units.minute")}` : m < 1440 ? `${Math.floor(m / 60)}${t("units.hour")}` : `${Math.floor(m / 1440)}${t("units.day")}`;
};

export default class Canvas {
  init(_p, cx) {
    this.size = { w: 1000, h: 700 };
    this.view = null; // null: fit everything on the first draw that has a size
    this.text = new Map(); // address -> { lines } | { failed: true }
    this.reading = new Map(); // address -> when the read began
    this.readAt = new Map();
    this.dirty = false;
    this.demoStore = parseStore(null);
    this.drag = null; this.last = null; this.front = []; this.sure = 0; this.movedAt = 0;
    this.handle = cx?.focus_handle?.() ?? null; // keyboard for Esc while dragging
    if (checking()) return;
    const old = upgraded(shared("hq.canvas"));
    if (old) setShared("hq.canvas", old);
    this.view = this.store().view;
    cx.timer.every(1000, (cx) => { this.keep(); this.read(cx); });
    // New text and the passing minutes draw together, not once per card.
    cx.timer.every(250, (cx) => {
      const minute = Math.floor(Date.now() / 60000);
      if ((this.dirty || minute !== this.minute) && this.showing()) { this.dirty = false; this.minute = minute; cx.notify(); }
    });
  }

  store() { return demo() ? this.demoStore : parseStore(shared("hq.canvas")); }
  save(store) { if (demo()) this.demoStore = store; else setShared("hq.canvas", store); }

  showing() { return window()?.visible !== false && activeScreen() === "canvas"; }

  model() {
    const src = orgSources();
    return canvasModel(org(), { ...src, panes: demo() ? [] : panes() });
  }

  // Once a second: write down new places and a settled view, forget what is gone.
  keep() {
    // A hidden screen is not drawn: what it drew last says nothing about what exists now.
    if (this.drag || !this.out || !this.showing() || this.drawn.demo !== demo()) return;
    const old = this.store();
    let next = pinned(old, this.out);
    if (this.drawn.ready) {
      const live = prune(next, new Set(this.out.cards.map((c) => c.address)), new Set(this.shown.known), this.drawn.offline);
      if (Object.keys(live.cards).length !== Object.keys(next.cards).length || Object.keys(live.frames).length !== Object.keys(next.frames).length) next = live;
    }
    for (const a of this.text.keys()) if (!this.out.cards.some((c) => c.address === a)) this.text.delete(a);
    if (this.movedAt && Date.now() - this.movedAt > 500) { this.movedAt = 0; next = { ...next, view: this.view }; }
    if (next !== old) this.save(next);
  }

  // The last lines of the cards on screen, each on its own so a slow machine holds up only its cards.
  read(cx) {
    if (demo() || !this.out || !this.showing() || detail(this.view?.z ?? 1) === "far") return;
    const now = Date.now(), last = (c) => this.readAt.get(c.address) ?? 0;
    for (const [address, at] of this.reading) if (now - at > READ_MS) this.reading.delete(address);
    const next = this.out.cards.filter((c) => this.onScreen(c) && !this.reading.has(c.address)).sort((a, b) => last(a) - last(b));
    for (const { address } of next.slice(0, READS - this.reading.size)) {
      this.reading.set(address, now); this.readAt.set(address, now);
      cx.spawn(async () => {
        let got = { failed: true };
        try { const r = await hc(["read", address, "--lines", "40"]); if (!r.code) got = { lines: cleanAsk(r.stdout, LINES) }; } catch {}
        if (this.reading.get(address) !== now) return; // given up on: a later read has taken over
        this.reading.delete(address);
        const was = this.text.get(address);
        if (JSON.stringify(was) === JSON.stringify(got)) return;
        this.text.set(address, got);
        this.dirty = true;
      });
    }
  }

  onScreen(c) {
    const v = this.view;
    if (!v) return true;
    const x = c.x * v.z + v.x, y = c.y * v.z + v.y;
    return x < this.size.w && y < this.size.h && x + c.w * v.z > 0 && y + c.h * v.z > 0;
  }

  look(view, cx) { this.view = view; this.movedAt = Date.now(); cx.notify(); }
  zoomTo(z, cx, p = null) { this.look(zoomAt(this.view, z, p?.x ?? this.size.w / 2, p?.y ?? this.size.h / 2), cx); }
  local(e) { const p = e.local_position ?? e.position, k = zoomOf(); return { x: p.x / k, y: p.y / k }; }

  wheel(e, cx) {
    const k = zoomOf();
    if (e.modifiers?.platform) return this.zoomTo(this.view.z * Math.exp(e.delta.y / k / 300), cx, this.local(e));
    this.look({ ...this.view, x: this.view.x + e.delta.x / k, y: this.view.y + e.delta.y / k }, cx);
  }

  // kind: "view" | "frame" | "card" | "size" (a card's corner). Every drag is measured from the press in window pixels, so app zoom cannot drift it.
  press(kind, id, e, cx) {
    cx.stop_propagation();
    this.drag = { kind, id, x: e.position.x, y: e.position.y, moved: false, demo: demo(), view: this.view, store: pinned(this.store(), this.out), cards: this.out.cards };
    if (kind !== "view") { const f = kind === "frame" ? id : this.out.cards.find((c) => c.address === id)?.frame; this.front = [...this.front.filter((x) => x !== f), f]; }
    this.handle?.focus();
  }

  move(e, cx) {
    const d = this.drag;
    if (!d) return;
    if (e.pressed_button !== "left") { this.cancel(cx); return; }
    const k = zoomOf(), dx = e.position.x - d.x, dy = e.position.y - d.y;
    if (!d.moved && Math.hypot(dx, dy) < CLICK_PX) return;
    d.moved = true;
    if (d.kind === "view") this.view = { ...d.view, x: d.view.x + dx / k, y: d.view.y + dy / k };
    else {
      const part = d.kind === "frame" ? "frames" : "cards", from = d.store[part][d.id], z = k * this.view.z;
      const f = d.kind === "frame" ? d.id : from.f, frames = { ...d.store.frames, [f]: { ...d.store.frames[f], m: true } };
      d.next = { ...d.store, frames };
      if (d.kind === "size") { const c = d.cards.find((c) => c.address === d.id); d.next = resizeCard(d.next, d.cards, d.id, c.w + dx / z, c.h + dy / z); }
      else d.next[part] = { ...d.next[part], [d.id]: { ...d.next[part][d.id], x: from.x + dx / z, y: from.y + dy / z } };
    }
    cx.notify();
  }

  cancel(cx) {
    if (this.drag?.kind === "view") this.view = this.drag.view;
    this.drag = null;
    cx.notify();
  }

  release(cx) {
    const d = this.drag;
    this.drag = null;
    if (!d) return;
    if (d.moved) this.movedAt = Date.now();
    if (d.moved && d.next && d.demo === demo()) this.save(d.next);
    if (!d.moved && d.kind === "card") this.click(d.id, cx);
    cx.notify();
  }

  // A click opens after the double-click time: the window would otherwise cover the card and take the second press.
  click(address, cx) {
    const c = this.find(address), twice = this.last?.address === address && Date.now() - this.last.at < DOUBLE_MS;
    this.last = twice ? null : { address, at: Date.now() };
    if (!c) return;
    if (twice) return goToTab(c.card);
    const mine = this.last;
    cx.timer.after(DOUBLE_MS, () => { if (this.last === mine && !this.drag && this.showing()) this.openCard(c); });
  }

  find(address) {
    for (const frame of this.shown?.frames ?? []) { const card = frame.cards.find((c) => c.address === address); if (card) return { frame, card }; }
    return null;
  }
  openCard({ frame, card }) { openTerminal({ address: card.address, title: titleOf(card), project: nameOf(frame), agent: card.agent, tab: card.tab }); }

  // The first waiting card, centred at a readable size, with its terminal open.
  goWaiting(cx) {
    const card = this.shown.frames.flatMap((f) => f.cards).find((c) => c.status === "blocked"), at = card && this.out.cards.find((c) => c.address === card.address);
    if (!at) return;
    const z = Math.max(0.85, this.view.z);
    this.look({ z, x: this.size.w / 2 - (at.x + at.w / 2) * z, y: this.size.h / 2 - (at.y + at.h / 2) * z }, cx);
    this.openCard(this.find(card.address));
  }

  // The local project under the pointer, else the nearest one.
  hireAt(e) {
    const p = this.local(e), v = this.view, x = (p.x - v.x) / v.z, y = (p.y - v.y) / v.z;
    const away = (f) => Math.hypot(Math.max(f.x - x, 0, x - f.x - f.w), Math.max(f.y - y, 0, y - f.y - f.h));
    const can = this.out.frames.map((f) => ({ ...f, info: this.shown.frames.find((s) => s.id === f.id) })).filter((f) => f.info?.canHire);
    openHire(can.sort((a, b) => away(a) - away(b))[0]?.info.space);
  }

  fitAll(cx) { this.look(fit(bounds(this.out.frames), this.size.w, this.size.h), cx); }

  tidyUp(cx) {
    if (Date.now() - this.sure > 4000) { this.sure = Date.now(); cx.notify(); cx.timer.after(4100, (cx) => cx.notify()); return; }
    this.sure = 0;
    const next = tidy(this.store());
    this.save(next);
    this.out = layout(this.shown.frames, next);
    this.fitAll(cx);
  }

  // Small, medium, large, small: every card and its text. A card dragged to its own size keeps that size.
  nextSize(cx) {
    const store = pinned(this.store(), this.out), all = Object.keys(SIZES), next = resizeAll(store, all[(all.indexOf(store.size) + 1) % all.length], this.view, this.size.w, this.size.h);
    this.save(next);
    this.look(next.view, cx);
  }

  frameEl(f, box) {
    const { z } = this.view, color = ink(f.color), size = font(13, z);
    return div().id(`frame-${f.id}`).absolute().left(box.x * z + this.view.x).top(box.y * z + this.view.y).w(box.w * z).h(box.h * z)
      .bg(tint(color, "14")).border(1).border_color(tint(color, "88")).rounded(8 * z).overflow_hidden().cursor_grab()
      .on_mouse_down("left", (e, cx) => this.press("frame", f.id, e, cx))
      .child(h_flex().h(Math.max(HEAD * z, size * 1.5)).px(12 * z).gap(8 * z).items_center().text_size(size)
        .child(div().min_w(0).truncate().font_semibold().text_color(color).child(nameOf(f)))
        .child(div().flex_1())
        .when(f.canHire && detail(z) !== "far", (el) => el.child(div().id(`frame-add-${f.id}`).flex_none().px(6).cursor_pointer().text_color(P.mut).hover((s) => s.text_color(P.accent))
          .on_mouse_down("left", (_e, cx) => cx.stop_propagation()).on_click(() => openHire(f.space)).child(t("floor.hireAgent")))));
  }

  cardEl(c, at) {
    const { z } = this.view, level = detail(z), color = STATUS[c.status] ?? P.line2, word = c.status ? t(`status.${c.status}`) : t("canvas.terminal");
    const wait = c.status === "blocked", size = font(12, z), got = demo() ? { lines: cleanAsk(FIXTURES["hq.demoAsks"][c.address] ?? t("canvas.demoText"), LINES) } : this.text.get(c.address);
    const inkOf = c.status === "idle" || !c.status ? P.mut : color;
    const root = v_flex().id(`card-${c.address}`).absolute().left(at.x * z + this.view.x).top(at.y * z + this.view.y).w(at.w * z).h(at.h * z)
      .rounded(8 * z).border(wait ? 2 : 1).border_color(wait ? P.yellow : P.line2).overflow_hidden().cursor_pointer().hover((s) => s.border_color(P.accent))
      .on_mouse_down("left", (e, cx) => this.press("card", c.address, e, cx))
      .on_mouse_down("right", (_e, cx) => { cx.stop_propagation(); if (c.agent) openAgentMenu({ address: c.address, name: titleOf(c) }); });
    if (level === "far") {
      const solid = c.status && c.status !== "idle";
      return root.bg(solid ? color : P.raised).text_color(solid ? P.bg : P.mut).items_center().justify_center().text_size(font(26, z))
        .child(div().max_w_full().px(3).truncate().font_semibold().child(titleOf(c)))
        .when(wait, (el) => el.child(div().max_w_full().px(3).truncate().text_size(10).child(word)));
    }
    const text = font(SIZES[this.sizeNow].text, z), row = text * 1.4, head = size * 2.2, fits = Math.max(1, Math.floor((at.h * z - head - 10 * z - 5) / row));
    const near = level === "near", time = near && c.since ? ago(c.since) : "";
    return root.bg(P.panel)
      .child(h_flex().flex_none().h(head).px(10 * z).gap(7 * z).items_center().bg(P.raised).text_size(size)
        .child(div().w(7).h(7).flex_none().rounded(4).bg(color))
        .child(div().min_w(0).truncate().font_semibold().text_color(P.fg).child(titleOf(c)))
        .when(near && Boolean(c.app) && c.app !== titleOf(c), (el) => el.child(div().min_w(0).truncate().text_color(P.dim).child(c.app)))
        .child(div().flex_1())
        .child(div().flex_none().text_color(inkOf).child(time ? `${word} · ${time}` : word)))
      .child(v_flex().flex_1().min_h(0).justify_end().overflow_hidden().px(10 * z).py(5 * z).text_size(text).text_color(P.mut).font_family(String(settings()?.font_family ?? "JetBrains Mono"))
        .children(got?.failed ? [div().text_color(P.dim).child(t("canvas.unreadable"))] : (got?.lines ?? []).slice(-fits).map((l) => div().flex_none().w_full().min_h(row).line_height(1.4).child(l || " "))))
      .when(c.ctx != null, (el) => el.child(div().flex_none().w_full().h(3).bg(P.line).child(div().h_full().w(`${Math.max(0, Math.min(100, c.ctx))}%`).bg(heat(c.ctx)))))
      .child(div().id(`card-size-${c.address}`).absolute().right(0).bottom(0).w(16).h(16).cursor_nwse_resize()
        .on_mouse_down("left", (e, cx) => this.press("size", c.address, e, cx))
        .child(div().absolute().right(3).bottom(3).w(8).h(8).border_r(2).border_b(2).border_color(P.dim)));
  }

  linkEl(link, at) {
    const a = at.get(link.from), b = at.get(link.to), v = this.view;
    if (!a || !b) return null;
    const mid = (c) => [(c.x + c.w / 2) * v.z + v.x, (c.y + c.h / 2) * v.z + v.y], [x0, y0] = mid(a), [x1, y1] = mid(b);
    const path = PathBuilder.stroke(link.active ? 2.5 : 1.5).move_to(x0, y0).line_to(x1, y1).build();
    return globalThis.window.paint_path(path, link.active ? P.accent : tint(P.mut, "77")).absolute().top(0).left(0).size_full();
  }

  toolbar(waiting) {
    const button = (id, label, act, color = P.fg) => div().id(id).px(9).h(26).flex().flex_none().items_center().bg(P.raised).border(1).border_color(P.line2).text_color(color).cursor_pointer()
      .hover((s) => s.border_color(P.accent)).on_mouse_down("left", (_e, cx) => cx.stop_propagation()).on_click((_e, cx) => act(cx)).child(label);
    const sure = Date.now() - this.sure <= 4000;
    return h_flex().absolute().left(12).right(12).bottom(12).gap(4).text_size(12)
      .when(waiting > 0, (el) => el.child(button("canvas-waiting", t("canvas.waiting", { n: waiting }), (cx) => this.goWaiting(cx), P.yellow)))
      .child(div().flex_1())
      .child(button("canvas-size", t(`canvas.size.${this.sizeNow}`), (cx) => this.nextSize(cx)))
      .child(button("canvas-out", "−", (cx) => this.zoomTo(this.view.z / 1.25, cx)))
      .child(button("canvas-100", `${Math.round(this.view.z * 100)}%`, (cx) => this.zoomTo(1, cx)))
      .child(button("canvas-in", "+", (cx) => this.zoomTo(this.view.z * 1.25, cx)))
      .child(button("canvas-fit", t("canvas.fit"), (cx) => this.fitAll(cx)))
      .child(button("canvas-tidy", t(sure ? "canvas.sure" : "canvas.tidy"), (cx) => this.tidyUp(cx), sure ? P.yellow : P.fg));
  }

  render() {
    const list = machines(), here = list.find((m) => m.name == null), was = this.drawn;
    // What was true for this draw; keep() judges its cards by it, not by what has changed since.
    this.drawn = {
      demo: demo(), ready: !demo() && spaces().length > 0 && (!here || here.layout === "ready"),
      offline: new Set(list.filter((m) => m.name != null && m.layout !== "ready").map((m) => m.name)),
    };
    if (was && was.demo !== this.drawn.demo) { this.drag = null; this.movedAt = 0; this.view = this.store().view; }
    const model = this.model(), store = this.drag?.next ?? this.store(), out = layout(model.frames, store, Boolean(this.drag));
    this.shown = model; this.out = out; this.sizeNow = store.size;
    // Until the person moves something the view keeps showing everything: projects and the size arrive late.
    if (!this.view || (!this.drag && !this.movedAt && !this.store().view)) this.view = fit(bounds(out.frames), this.size.w, this.size.h);
    const boxes = new Map(out.frames.map((f) => [f.id, f])), at = new Map(out.cards.map((c) => [c.address, c]));
    const order = [...model.frames].sort((a, b) => this.front.indexOf(a.id) - this.front.indexOf(b.id));
    const waiting = model.frames.flatMap((f) => f.cards).filter((c) => c.status === "blocked").length;
    let stage = div().id("canvas").relative().size_full().overflow_hidden().bg(P.bg).border(1).border_color(P.line).text_color(P.fg)
      .on_size_change((s, cx) => {
        const k = zoomOf(), w = (s?.width ?? 0) / k, h = (s?.height ?? 0) / k;
        if (!w || !h || (Math.abs(w - this.size.w) < 2 && Math.abs(h - this.size.h) < 2)) return;
        this.size = { w, h };
        cx.notify();
      })
      .on_scroll_wheel((e, cx) => this.wheel(e, cx))
      .on_pinch((e, cx) => this.zoomTo(this.view.z * (1 + e.delta), cx, this.local(e)))
      .on_mouse_down("left", (e, cx) => this.press("view", null, e, cx))
      .on_mouse_down("right", (e) => this.hireAt(e))
      .on_window_mouse_move((e, cx) => this.move(e, cx))
      .on_window_mouse_up("left", (_e, cx) => this.release(cx))
      .on_key_down((e, cx) => { if (this.drag && (e.key === "escape" || e.keystroke === "escape")) { cx.stop_propagation(); this.cancel(cx); } });
    if (this.handle) stage = stage.track_focus(this.handle);
    return stage
      .children(model.links.map((l) => this.linkEl(l, at)))
      .children(order.map((f) => this.frameEl(f, boxes.get(f.id))))
      .children(order.flatMap((f) => f.cards).filter((c) => this.onScreen(at.get(c.address))).map((c) => this.cardEl(c, at.get(c.address))))
      .child(this.toolbar(waiting));
  }
}
