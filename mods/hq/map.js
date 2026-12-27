// MAP board: every agent at its own place, lines between those that wrote to each other in the last hour, and beside
// it who waits for you. Messages come from helpers/talk.py and stay in this object: shared state is written to disk.
import { div, PathBuilder } from "gpui-kit";
import { h_flex, v_flex, Input } from "gpui-base";
import { agents, appHome, checking, exec, hc, machines, readTextFile, setShared, settings, shared, spaces, terminals, window } from "herdr";
import { P, data, heat } from "./kit.js";
import { FIXTURES } from "./fixtures.js";
import { bindOrg, orgSources } from "./org.js";
import { STATES, around, mapModel } from "./mapmodel.js";
import { CARD, SIZES, between, boxOf, cellAt, dropCard, gridFor, inheritPlaces, parsePlaces, pinPlaces, placeCards, prunePlaces, spanCard } from "./maplayout.js";
import { Waiting } from "./waiting.js";
import { openAgentMenu } from "./agentmenu.js";
import { openHire } from "./hire.js";
import { goToTab, openTerminal } from "./termwin.js";
import { activeScreen } from "./nav.js";
import { demo, errText } from "./gitpop.js";
import { span } from "./projects.js";
import { button, lines, muted } from "./panel.js";
import { t } from "./i18n/index.js";

bindOrg({ spaces, agents, terminals, appHome, readTextFile, shared });

const CLICK_PX = 4, DOUBLE_MS = 300, TALK_MS = 15e3, FRESH_MS = 10 * 60e3;
const TONE = { you: "yellow", stuck: "red", peer: "mauve", working: "blue", done: "green", idle: "mut" };
const tone = (state) => P[TONE[state]];
const zoomOf = () => (Number(settings()?.zoom) > 0 ? Number(settings().zoom) : 1);
const ago = (ms) => (ms < 60e3 ? t("map.now") : span(ms));

export default class MapBoard extends Waiting {
  init(p, cx) {
    this.size = { w: 900, h: 640 };
    this.talk = null; this.talkAt = 0; this.talkErr = null; this.talking = false;
    this.sel = null; this.drag = null; this.last = null;
    this.demoStore = parsePlaces(null);
    this.handle = cx?.focus_handle?.() ?? null; // keyboard for N and Esc
    super.init(p, cx);
    if (checking()) return;
    cx.timer.every(1000, (cx) => {
      if (!this.showing()) return;
      this.keepPlaces(); this.readTalk(cx);
      const minute = Math.floor(Date.now() / 60e3);
      if (minute !== this.minute) { this.minute = minute; cx.notify(); }
    });
  }

  showing() { return window()?.visible !== false && activeScreen() === "map"; }
  store() { return demo() ? this.demoStore : parsePlaces(shared("hq.map")); }
  save(store) { if (demo()) this.demoStore = store; else setShared("hq.map", store); }

  // Who wrote to whom, from the logs of the Claude sessions on this computer.
  readTalk(cx) {
    if (demo() || this.talking || Date.now() - this.talkAt < TALK_MS) return;
    this.talking = true; this.talkAt = Date.now();
    const sessions = Object.fromEntries(terminals().filter((x) => x.labels?.["revive.session"]).map((x) => [x.address, x.labels["revive.session"]]));
    cx.spawn(async (cx) => {
      try {
        const r = await exec("python3", ["-I", `${appHome()}/mods/hq/helpers/talk.py`, JSON.stringify(sessions)], { timeout: 12e3 }), got = JSON.parse(r.stdout);
        if (got.error) throw new Error(got.error);
        this.talk = got; this.talkErr = null;
      } catch (e) { this.talkErr = String(e?.message ?? e).slice(0, 120); } finally { this.talking = false; cx.notify(); }
    });
  }

  sources(now) {
    if (!demo()) { const { agents, terminals } = orgSources(); return { agents, terminals, talk: this.talk }; }
    const { agents, terminals } = FIXTURES["hq.demoOrg"], talk = FIXTURES["hq.demoTalk"], at = (x) => ({ ...x, at: now + x.at });
    return {
      agents, terminals: terminals.map((x) => ({ ...x, labels: { "org.role": x.labels["org.role"], ...talk.labels[x.address] } })),
      talk: { messages: talk.messages.map(at), agents: Object.fromEntries(Object.entries(talk.agents).map(([k, a]) => [k, { last: now + a.last, helpers: a.helpers.map(at) }])) },
    };
  }

  keepPlaces() {
    if (this.drag || !this.at || this.drawnDemo !== demo()) return;
    const old = this.store(), all = [...this.model.nodes, ...this.model.rest], list = machines(), here = list.find((m) => m.name == null);
    let next = pinPlaces(inheritPlaces(old, all), this.at, this.grid);
    // A machine out of reach hides its spaces; only when all answer does a missing space mean a deleted one.
    if (!demo() && spaces().length && (!here || here.layout === "ready") && !list.some((m) => m.name != null && m.layout !== "ready")) {
      const ids = spaces().map((s) => `${s.id}/`);
      next = prunePlaces(next, (k) => ids.some((x) => k.startsWith(x)));
    }
    if (next !== old) this.save(next);
  }

  node(key) { return [...this.model.nodes, ...this.model.rest].find((n) => n.key === key) ?? null; }
  pick(key, cx) {
    this.sel = key === this.sel ? null : key;
    const n = this.sel && this.node(this.sel);
    if (n) this.input(n.address); // a field cannot be made while drawing
    cx.notify();
  }
  next(cx) {
    const keys = this.waits.map((c) => this.keyOf(c.address)).filter(Boolean);
    if (keys.length) { this.sel = null; this.pick(keys[(keys.indexOf(this.lastNext) + 1) % keys.length], cx); this.lastNext = this.sel; }
  }
  keyOf(address) { return [...this.model.nodes, ...this.model.rest].find((n) => n.address === address)?.key ?? null; }

  // The field of an agent that asks nothing sends a plain message. What was drawn decides, never what it became since:
  // an answer to a question must not reach an agent that works again.
  send(cx, address, given = null) {
    if (given != null || this.drawn[address]?.want !== "message") return super.send(cx, address, given);
    const field = this.inputs.get(address), text = field?.value() ?? "", note = (key, detail = "") => { this.notes[address] = { key, detail }; cx.notify(); };
    if (!text.trim() || this.notes[address]?.key === "sending") return;
    if (demo()) return note("demo");
    note("sending");
    cx.spawn(async (cx) => {
      const note = (key, detail = "") => { this.notes[address] = { key, detail }; cx.notify(); }, from = Date.now();
      // Without --force hc refuses to type into a program that waits for a choice.
      const r = await hc(["send", "--", address, text]).catch((e) => ({ code: -1, stderr: String(e?.message ?? e) }));
      if (r?.code !== 0) return note("failed", errText(r, t("pr.hcFailed")));
      field.set_value("");
      note(Date.now() - from > 3000 ? "late" : "sent");
    });
  }

  // kind: "card" | "size" (its corner). Measured from the press in window pixels, so app zoom cannot drift it.
  press(kind, key, e, cx) {
    cx.stop_propagation();
    this.drag = { kind, key, x: e.position.x, y: e.position.y, dx: 0, dy: 0, moved: false, demo: demo(), store: pinPlaces(inheritPlaces(this.store(), [...this.model.nodes, ...this.model.rest]), this.at, this.grid) };
    this.handle?.focus();
  }
  move(e, cx) {
    const d = this.drag;
    if (!d) return;
    if (e.pressed_button !== "left") return this.cancel(cx);
    const k = zoomOf(); d.dx = (e.position.x - d.x) / k; d.dy = (e.position.y - d.y) / k;
    if (!d.moved && Math.hypot(d.dx, d.dy) < CLICK_PX) return;
    d.moved = true; d.next = this.dropped(d);
    cx.notify();
  }
  dropped(d) {
    const cell = this.at.get(d.key), { w, h } = this.size, g = this.grid;
    if (!cell) return null;
    if (d.kind === "size") return spanCard(d.store, this.at, g, d.key, cell.w + d.dx / (w / g.cols), cell.h + d.dy / (h / g.rows));
    return dropCard(d.store, this.at, g, d.key, cellAt(((cell.c + 0.5) * w) / g.cols + d.dx, ((cell.r + 0.5) * h) / g.rows + d.dy, w, h, g));
  }
  cancel(cx) { this.drag = null; cx.notify(); }
  release(cx) {
    const d = this.drag;
    this.drag = null;
    if (!d) return;
    if (d.moved && d.next && d.demo === demo()) this.save(d.next);
    if (!d.moved && d.kind === "card") this.click(d.key, cx);
    cx.notify();
  }
  click(key, cx) {
    const twice = this.last?.key === key && Date.now() - this.last.at < DOUBLE_MS, n = this.node(key);
    this.last = twice ? null : { key, at: Date.now() };
    if (twice && n) return this.goTo(n);
    this.pick(key, cx);
  }
  goTo(n) { goToTab({ address: n.address, agent: true, tab: n.tab }); }
  open(n) { openTerminal({ address: n.address, title: n.name, project: n.space, agent: true, tab: n.tab }); }

  nextSize(cx) {
    const all = Object.keys(SIZES), store = this.store();
    this.save({ ...store, size: all[(all.indexOf(store.size) + 1) % all.length] }); cx.notify();
  }

  key(e, cx) {
    const k = e.key ?? e.keystroke;
    if (k === "escape" && (this.drag || this.sel)) { cx.stop_propagation(); if (this.drag) return this.cancel(cx); this.sel = null; cx.notify(); }
    if (k === "n" && !e.modifiers?.platform && !e.modifiers?.control) { cx.stop_propagation(); this.next(cx); }
  }

  ciText(repo) {
    const [mark, color] = { ok: ["CI ✓", P.green], fail: ["CI ✗", P.red], run: ["CI …", P.yellow] }[repo?.ci?.state] ?? [];
    return mark ? div().flex_none().text_color(color).child(mark) : null;
  }

  cardEl(n, now) {
    const box = boxOf(this.at.get(n.key), this.size.w, this.size.h, this.grid), d = this.drag?.moved && this.drag.key === n.key ? this.drag : null, k = this.grid.k;
    const lift = d?.kind === "card" ? d : null, grow = d?.kind === "size" ? d : null, on = this.sel === n.key, low = this.grid.low && !n.big;
    const color = tone(n.state), size = Math.max(11, 13 * k), small = Math.max(10.5, 12 * k), time = n.since == null ? "" : ago(now - n.since);
    const h = Math.max(30, box.h + (grow?.dy ?? 0)), rows = Math.floor((h - CARD.h * k) / (small * 1.5)), ci = this.ciText(n.repo);
    const said = rows > 0 ? this.model.messages.filter((m) => m.from === n.key || m.to === n.key).slice(-rows).reverse() : [];
    return v_flex().id(`map-card-${n.key}`).absolute().left(box.x + (lift?.dx ?? 0)).top(box.y + (lift?.dy ?? 0)).w(Math.max(80, box.w + (grow?.dx ?? 0))).h(h)
      .px(11 * k).py(low ? 4 : 8 * k).gap(low ? 0 : 2).bg(on ? P.raised : P.panel).border(1).border_l(4).border_color(on ? P.accent : color).rounded(6).overflow_hidden().cursor_pointer().text_size(small)
      .when(this.lit && !this.lit.has(n.key), (el) => el.opacity(0.28)).hover((s) => s.bg(P.raised))
      .on_mouse_down("left", (e, cx) => this.press("card", n.key, e, cx))
      .on_mouse_down("right", (_e, cx) => { cx.stop_propagation(); openAgentMenu({ address: n.address, name: n.name }); })
      .child(h_flex().flex_none().gap(8).child(div().flex_1().min_w(0).truncate().font_semibold().text_size(size).child(n.name)).child(div().flex_none().text_color(P.mut).child(time)))
      .child(div().flex_none().truncate().text_color(color).child(t(`map.state.${n.state}`)))
      .when(!low, (el) => el.child(rows > 0 ? lines(n.what ?? "", Math.min(3, rows + 1), small).flex_none() : div().flex_none().truncate().text_color(P.mut).child(n.what || " "))
        .children(said.map((m) => div().flex_none().truncate().text_color(P.mut).child(this.sentence(m))))
        .child(div().flex_1())
        .when(n.ctx != null || Boolean(ci), (el) => el.child(h_flex().flex_none().gap(8).pr(8).items_center().text_color(P.mut)
          .children([ci].filter(Boolean))
          .when(n.ctx != null, (el) => el.child(div().flex_1().h(4).rounded(2).bg(P.line).child(div().h_full().rounded(2).w(`${n.ctx}%`).bg(n.ctx > 65 ? heat(n.ctx) : P.mut)))
            .child(div().flex_none().child(t("map.percent", { n: Math.round(n.ctx) })))))))
      .when(!low, (el) => el.child(div().id(`map-size-${n.key}`).absolute().right(0).bottom(0).w(14).h(14).cursor_nwse_resize().tooltip(t("map.stretch"))
        .on_mouse_down("left", (e, cx) => this.press("size", n.key, e, cx))
        .child(div().absolute().right(3).bottom(3).w(6).h(6).border_r(2).border_b(2).border_color(P.dim))));
  }

  // The helper agents under a card; those still running first.
  pillsEl(n) {
    if (!n.helpers.length || this.grid.low || (this.drag?.moved && this.drag.key === n.key)) return null;
    const box = boxOf(this.at.get(n.key), this.size.w, this.size.h, this.grid), rest = n.helpers.length - 2;
    const pill = (text, live) => div().min_w(0).truncate().px(7).border(1).border_color(live ? P.line2 : P.line).rounded(9).bg(P.bg).text_color(live ? P.fg : P.mut).child(text);
    return h_flex().absolute().left(box.x + 8).top(box.y + box.h + 5).w(box.w - 8).gap(5).text_size(11).when(this.lit && !this.lit.has(n.key), (el) => el.opacity(0.28))
      .children(n.helpers.slice(0, 2).map((h) => pill(`${h.done ? "✓" : "◌"} ${h.name}`, !h.done))).when(rest > 0, (el) => el.child(div().flex_none().text_color(P.mut).child(`+${rest}`)));
  }

  linkEls(l, now) {
    const { w, h } = this.size, a = this.at.get(l.from), b = this.at.get(l.to), ends = a && b && between(boxOf(a, w, h, this.grid), boxOf(b, w, h, this.grid));
    if (!ends) return [];
    const [[x0, y0], [x1, y1]] = ends, len = Math.hypot(x1 - x0, y1 - y0) || 1, ux = (x1 - x0) / len, uy = (y1 - y0) / len, color = l.open ? P.mauve : P.accent;
    const faint = this.lit && l.a !== this.sel && l.b !== this.sel, layer = (path) => globalThis.window.paint_path(path, color).absolute().top(0).left(0).size_full().when(faint, (el) => el.opacity(0.2));
    let stroke = PathBuilder.stroke(1.2 + Math.min(5, l.n)).move_to(x0, y0).line_to(x1 - ux * 6, y1 - uy * 6);
    if (l.open) stroke = stroke.dash_array([7, 5]);
    const head = PathBuilder.fill().move_to(x1, y1).line_to(x1 - ux * 11 - uy * 6, y1 - uy * 11 + ux * 6).line_to(x1 - ux * 11 + uy * 6, y1 - uy * 11 - ux * 6).close();
    const label = l.open ? ago(now - l.at) : String(l.n), lift = len < 110 && Math.abs(ux) > 0.5 ? 18 : 0; // a short line stays visible under its number
    return [layer(stroke.build()), layer(head.build()).when(!faint && now - l.at < FRESH_MS, (el) => el.loop("opacity", { from: 0.35, to: 1, period: 1400 })), // a recent one pulses
      div().absolute().left((x0 + x1) / 2 - 40).top((y0 + y1) / 2 - 10 - lift).w(80).flex().justify_center().when(faint, (el) => el.opacity(0.2))
        .child(div().id(`map-link-${l.a}-${l.b}`).px(8).h(20).flex().items_center().border(1).border_color(color).rounded(10).bg(P.bg).text_size(12).cursor_pointer().tooltip(`${this.sentence(l)} · ${ago(now - l.at)}`)
          .on_mouse_down("left", (_e, cx) => cx.stop_propagation()).on_click((_e, cx) => { this.sel = null; this.pick(l.to, cx); })
          .child(label))];
  }

  nameOf(key) { return this.node(key)?.name ?? ""; }
  sentence(m) { return `${this.nameOf(m.from)} → ${this.nameOf(m.to)}${m.text ? `: ${m.text}` : ""}`; }

  logRow(e, i, now) {
    const key = e.key ?? e.to, text = e.type === "message" ? this.sentence(e) : `${this.nameOf(e.key)}: ${t(`map.log.${e.type}`, { name: e.text ?? "" })}`;
    return h_flex().id(`map-log-${i}`).flex_none().items_start().gap(8).px(6).py(3).rounded(4).cursor_pointer().hover((s) => s.bg(P.raised)).on_click((_e, cx) => { this.sel = null; this.pick(key, cx); })
      .child(div().w(52).flex_none().text_color(P.mut).child(ago(now - e.at))).child(lines(text, 2).flex_1().min_w(0));
  }

  overview(now) {
    const log = this.model.log;
    return [
      muted(`${t("map.yours")} ${this.waits.length}`),
      ...(this.waits.length ? this.waits.map((c) => { const key = this.keyOf(c.address); return this.waitingCard(c, key ? this.nameOf(key) : c.space, (_e, cx) => { if (key) this.pick(key, cx); }); }) : [div().child(t("map.nobody"))]),
      div().mt(10).text_color(P.mut).child(t("map.log")),
      ...(this.talkErr ? [div().text_color(P.yellow).child(t("map.talkFailed", { why: this.talkErr }))] : []),
      ...(log.length ? [v_flex().mx(-6).children(log.map((e, i) => this.logRow(e, i, now)))] : [muted(t("map.quiet"))]),
    ];
  }

  detail(n, now) {
    const c = this.waits.find((x) => x.address === n.address), field = this.inputs.get(n.address), said = this.model.messages.filter((m) => m.from === n.key || m.to === n.key).reverse();
    const open = (m) => this.model.links.some((l) => l.open && l.from === m.from && l.to === m.to && l.at === m.at), color = tone(n.state);
    if (!c) this.drawn[n.address] = { want: "message" };
    const head = (text) => div().mt(10).text_color(P.mut).child(text);
    return [
      h_flex().gap(8).items_center().child(div().flex_1().min_w(0).truncate().text_size(17).font_semibold().child(n.name)).child(button("map-close", t("map.close"), (_e, cx) => { this.sel = null; cx.notify(); })),
      div().text_color(color).child(`${t(`map.state.${n.state}`)}${n.since == null ? "" : `, ${ago(now - n.since)}`}`),
      ...(n.state === "stuck" ? [muted(t("map.stuckWhy"))] : []),
      ...(n.what ? [div().child(n.what)] : []),
      ...(c ? [this.answers(c)] : field ? [h_flex().gap(6)
        .child(div().flex_1().min_w(0).h(30).px(8).border(1).border_color(P.line2).rounded(5).bg(P.bg).child(Input.new(field).h_full().text_color(P.fg)))
        .child(button("map-send", t("asks.send"), (_e, cx) => this.send(cx, n.address))), ...[this.note(n.address)].filter(Boolean)] : []),
      h_flex().flex_wrap().gap(6).child(button("map-terminal", t("map.terminal"), () => this.open(n))).child(button("map-tab", t("canvas.goToTab"), () => this.goTo(n)))
        .when(spaces().some((s) => s.id === n.spaceId && !s.machine), (el) => el.child(button("map-hire", t("floor.hireAgent"), () => openHire(n.spaceId)))),
      ...(n.ctx != null ? [muted(t("map.ctx", { n: Math.round(n.ctx) }))] : []),
      ...(n.repo?.ready ? [muted(t("map.ready", { n: n.repo.ready }))] : []),
      head(t("map.talked")),
      ...(said.length ? said.slice(0, 12).map((m) => v_flex().flex_none().p(8).gap(2).bg(P.panel).border(1).border_color(P.line).rounded(6)
        .child(h_flex().gap(8).text_size(12).text_color(P.mut).child(div().flex_1().min_w(0).truncate().child(`${this.nameOf(m.from)} → ${this.nameOf(m.to)}`)).child(div().flex_none().child(ago(now - m.at))))
        .when(Boolean(m.text), (el) => el.child(div().child(m.text))).when(open(m), (el) => el.child(div().text_size(12).text_color(P.mauve).child(t("map.open"))))) : [muted(t("map.quiet"))]),
      head(t("map.helpers")),
      ...(n.helpers.length ? n.helpers.slice(0, 12).map((h) => h_flex().gap(8).child(div().flex_1().min_w(0).truncate().child(h.name)).child(div().flex_none().text_color(h.done ? P.mut : P.blue).child(t(h.done ? "map.helperDone" : "map.helperRuns")))) : [muted(t("map.none"))]),
    ];
  }

  render() {
    const now = Date.now(), cards = this.cards(), raw = this.store();
    this.waits = cards;
    this.drawnDemo = demo();
    this.model = mapModel({ ...this.sources(now), questions: new Map(cards.map((c) => [c.address, this.questionOf(c)])), repos: data("hq.today")?.repos ?? [], places: raw.places, now });
    const { nodes, rest, links } = this.model, keys = nodes.map((n) => n.key), store = inheritPlaces(raw, [...nodes, ...rest]);
    if (!this.drag) { // a drag keeps the grid it started on
      this.grid = gridFor(keys, store, this.size.w, this.size.h);
      this.at = placeCards(keys, links, store, this.grid);
    }
    const shown = nodes.filter((n) => this.at.has(n.key)), sel = this.sel && this.node(this.sel);
    this.lit = sel ? around(links, this.sel) : null;
    const all = [...nodes, ...rest], count = (s) => (s === "you" ? cards.length : s === "idle" ? all.filter((n) => n.state === "idle" || n.state === "done").length : all.filter((n) => n.state === s).length);
    const chip = (n) => div().id(`map-rest-${n.key}`).flex_none().px(9).py(2).border(1).border_color(this.sel === n.key ? P.accent : P.line).rounded(5).cursor_pointer().hover((s) => s.border_color(P.accent)).on_click((_e, cx) => this.pick(n.key, cx))
      .child(h_flex().gap(6).child(n.name).child(muted(n.since == null ? "" : ago(now - n.since))));
    const target = this.drag?.moved && this.drag.next && this.drag.kind === "card" ? boxOf({ ...this.at.get(this.drag.key), ...cellAt(this.drag.next.places[this.drag.key].x, this.drag.next.places[this.drag.key].y, 1, 1, this.grid) }, this.size.w, this.size.h, this.grid) : null;
    const front = (a, b) => Number(a.key === this.drag?.key) - Number(b.key === this.drag?.key);

    let stage = div().id("map").relative().flex_1().min_h(0).overflow_hidden()
      .on_size_change((s, cx) => {
        const k = zoomOf(), w = (s?.width ?? 0) / k, h = (s?.height ?? 0) / k;
        if (!w || !h || (Math.abs(w - this.size.w) < 2 && Math.abs(h - this.size.h) < 2)) return;
        this.size = { w, h }; this.drag = null;
        cx.notify();
      })
      .on_mouse_down("left", (_e, cx) => { this.handle?.focus(); if (this.sel) { this.sel = null; cx.notify(); } })
      .on_window_mouse_move((e, cx) => this.move(e, cx)).on_window_mouse_up("left", (_e, cx) => this.release(cx))
      .on_key_down((e, cx) => this.key(e, cx));
    if (this.handle) stage = stage.track_focus(this.handle);

    return v_flex().size_full().bg(P.bg).text_size(13).text_color(P.fg)
      .child(h_flex().flex_none().flex_wrap().gap(18).px(16).py(10).items_center().text_size(15)
        .children(STATES.filter((s) => s !== "done" && count(s)).map((s) => h_flex().gap(7).items_center().child(div().w(9).h(9).rounded(5).bg(tone(s))).child(t(`map.count.${s}`, { n: count(s) }))))
        .child(div().flex_1())
        .child(h_flex().gap(6).text_size(13).child(button("map-size", t(`canvas.size.${store.size}`), (_e, cx) => this.nextSize(cx)))
          .when(cards.length > 0, (el) => el.child(button("map-next", t("map.next"), (_e, cx) => this.next(cx), { tip: t("map.nextTip") })))))
      .child(h_flex().flex_1().min_h(0).items_stretch()
        .child(v_flex().flex_1().min_w(0)
          .child(stage
            .children(links.flatMap((l) => this.linkEls(l, now)))
            .when(Boolean(target), (el) => el.child(div().absolute().left(target.x).top(target.y).w(target.w).h(target.h).border(2).border_dashed().border_color(P.accent).rounded(6)))
            .children(shown.map((n) => this.pillsEl(n)).filter(Boolean)).children([...shown].sort(front).map((n) => this.cardEl(n, now)))
            .when(!nodes.length, (el) => el.child(div().p(16).child(muted(t(rest.length ? "map.allRest" : "map.empty"))))))
          .when(rest.length > 0, (el) => el.child(h_flex().flex_none().flex_wrap().gap(8).px(14).py(8).items_center().child(muted(t("map.rest"))).children(rest.map(chip)))))
        .child(v_flex().id("map-side").w(350).flex_none().h_full().overflow_y_scrollbar().gap(8).px(16).py(14).bg(P.chrome).border_l(1).border_color(P.line)
          .on_key_down((e, cx) => { if ((e.key ?? e.keystroke) === "escape") this.key(e, cx); })
          .children(sel ? this.detail(sel, now) : this.overview(now))))
      .child(h_flex().flex_none().flex_wrap().gap(18).px(16).py(6).border_t(1).border_color(P.line).text_size(12).text_color(P.mut)
        .children(["map.legend.line", "map.legend.open", "map.legend.pills", "map.legend.bar", "map.legend.click"].map((k) => div().child(t(k)))));
  }
}
