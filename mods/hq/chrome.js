// The window's own furniture, in Turkish and in the HQ palette: the brand header and the
// sidebar footer, the status bar, and the header drawn on every pane. Adapted from Pixel HQ's
// company-brand, company-status and company-pane (MIT, see docs/LICENSE-pixel-hq).

import { div, svg } from "gpui-kit";
import { h_flex, v_flex, InputState, Input } from "gpui-base";
import { run, props, window, shared, setShared, updates, layout, panes, agents, spaces, terminals, home, setBadge, keys, hc, notify, openOverlay, closeOverlay } from "herdr";
import { P, STATUS } from "./kit.js";
import { SpotifyStrip } from "./spotify.js";
import { find } from "./nav.js";
import { org, orgSources } from "./org.js";
import { speciesOf, mood, duckMood, duckWidth } from "./pets.js";
import { openAgentMenu, ROLE_CHOICES, hcFailMessage, roleLabel, roleValue } from "./agentmenu.js";
import { closeVoice, voiceButton, voiceStatusButton } from "./voice.js";
import { updateChip, watchUpdate } from "./update.js";
import { openAsks } from "./asks.js";
import { t, lang, languages, setLang } from "./i18n/index.js";

const ICON = (name) => `mods/hq/icons/${name}.svg`;
const narrow = () => (find(layout(), "sidebar")?.size?.px ?? Infinity) < 160;

function toggleSidebar() {
  const width = find(layout(), "sidebar")?.size?.px;
  if (!narrow()) setShared("sidebar.width", width);
  run("layout.resize", { id: "sidebar", px: narrow() ? (shared("sidebar.width") ?? 232) : window()?.platform === "macos" ? 76 : 44 });
}

const iconButton = (id, icon, tip, action) =>
  div().id(id).size(26).flex_none().flex().items_center().justify_center().cursor_pointer().tooltip(tip)
    .hover((s) => s.bg(P.raised))
    .on_mouse_down("left", (_e, cx) => cx.stop_propagation()).on_click(action)
    .child(svg(ICON(icon)).size(15).text_color(P.mut));

// ---------- brand header / sidebar footer ----------
// The name is the person's: click either line to rename it. Kept in shared("hq.brand").
export const DEFAULT_BRAND = { top: "HERDR", name: "AGENT HQ" };
export const brand = () => ({ ...DEFAULT_BRAND, ...(shared("hq.brand") ?? {}) });

// The mark: a pixel office, 7 x 7 cells. Its four windows are the company at a glance: one
// lights up per working agent (blue), and one blinks amber while somebody waits for you.
const CELL = 4;
const BUILDING = [
  "..xxx..",
  ".xxxxx.",
  ".xaxbx.",
  ".xxxxx.",
  ".xcxdx.",
  ".xxxxx.",
  "xxx.xxx",
];
function mark() {
  const list = orgSources().agents;
  const working = list.filter((a) => a.status === "working").length;
  const waiting = list.some((a) => a.status === "blocked");
  const lit = Math.min(4, working);
  const cells = [];
  BUILDING.forEach((row, y) => [...row].forEach((ch, x) => {
    if (ch === ".") return;
    const at = (el) => el.absolute().left(x * CELL).top(y * CELL).w(CELL).h(CELL);
    if (ch === "x") return cells.push(at(div()).bg(P.accent));
    const i = "abcd".indexOf(ch);
    if (waiting && i === 3) return cells.push(at(div()).bg(P.yellow).loop("opacity", { from: 0.25, to: 1, period: 900 }));
    cells.push(at(div()).bg(i < lit ? P.blue : P.bg));
  }));
  return div().relative().flex_none().w(7 * CELL).h(7 * CELL).children(cells);
}

export class Brand {
  init(_props, cx) {
    this.editing = null;
    this.input = InputState.new({ placeholder: "" });
    this.input.on("submit", (_e, cx) => this.commit(cx));
    this.input.on("blur", (_e, cx) => { if (this.editing) { this.editing = null; cx.notify(); } });
  }

  start(field, cx) {
    this.editing = field;
    this.input.set_value(brand()[field]);
    cx.notify();
    cx.timer.after(40, () => this.input.focus());
  }

  // An empty name goes back to the default one.
  commit(cx) {
    const field = this.editing;
    if (!field) return;
    const value = this.input.value().trim().slice(0, 24);
    const next = { ...(shared("hq.brand") ?? {}) };
    if (value && value !== DEFAULT_BRAND[field]) next[field] = value; else delete next[field];
    setShared("hq.brand", next);
    this.editing = null;
    cx.notify();
  }

  line(field, size, color, bold) {
    if (this.editing === field) {
      return div().id(`brand-edit-${field}`).h(size + 7).w(120).px(3).border(1).border_color(P.accent).bg(P.bg)
        .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
        .child(Input.new(this.input).h_full().text_size(size).text_color(P.fg));
    }
    return div().id(`brand-${field}`).truncate().text_size(size).text_color(color)
      .when(bold, (el) => el.font_semibold())
      .hover((s) => s.text_color(P.accent))
      .child(brand()[field]);
  }

  render() {
    const collapsed = narrow(), mac = window()?.platform === "macos";
    if (props()?.footer) {
      const row = (id, icon, label, action, dot) =>
        h_flex().id(id).h(26).px(8).gap(7).items_center().cursor_pointer().border(1).border_color(P.line2).bg(P.raised)
          .font_semibold().text_size(10).text_color(P.mut)
          .hover((s) => s.text_color(P.fg).border_color(P.accent))
          .when(collapsed, (el) => el.w(30).px(0).justify_center().tooltip(label))
          .on_click(action)
          .child(svg(ICON(icon)).size(14).flex_none())
          .when(!collapsed, (el) => el.child(label))
          .when(Boolean(dot) && !collapsed, (el) => el.child(div().flex_1()).child(div().size(6).bg(P.accent)));
      return v_flex().size_full().bg(P.chrome).border_t(1).border_color(P.line).px(collapsed ? 6 : 8).py(5).gap(4)
        .when(collapsed, (el) => el.items_center())
        .child(row("settings", "settings", t("brand.settings"), () => run("app.settings"), updates().app.ready))
        .child(row("machine", "plus", t("brand.addMachine"), () => run("mod.open", { name: "machine-add" })));
    }
    return h_flex().size_full().bg(P.chrome).pl(collapsed ? 6 : 12).pr(8).gap(4).items_center()
      .when(mac && !window()?.fullscreen && !collapsed, (el) => el.pl(76))
      .when(!collapsed, (el) => el.child(h_flex().flex_1().min_w(0).gap(10).items_center()
        .child(mark())
        .child(v_flex().id("brand-logo").min_w(0).cursor_pointer().tooltip(t("brand.menu"))
          .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
          .on_click(() => openOverlay({ mod: "hq", kind: "popup", width: 220, height: 112, props: { role: "brandmenu" } }))
          .child(this.line("top", 9.5, P.dim, false)).child(this.line("name", 13, P.fg, true)))))
      .when(!collapsed, (el) => el.child(iconButton("search", "search", t("brand.search"), () => run("mod.open", { name: "picker" }))))
      .when(!(collapsed && mac), (el) => el.child(iconButton("sidebar-toggle", "sidebar", t("brand.collapse"), toggleSidebar)));
  }
}

export class BrandMenu {
  init(p, cx) {
    const pr = props() ?? p ?? {};
    this.overlay = pr.overlay; this.field = pr.field ?? null; this.rename = Boolean(pr.rename);
    this.input = InputState.new({ placeholder: "" });
    if (this.field) { this.input.set_value(brand()[this.field]); cx?.timer.after(40, () => this.input.focus()); }
    this.input.on("submit", () => {
      const value = this.input.value().trim().slice(0, 24), next = { ...(shared("hq.brand") ?? {}) };
      if (value && value !== DEFAULT_BRAND[this.field]) next[this.field] = value; else delete next[this.field];
      setShared("hq.brand", next); if (this.overlay) closeOverlay(this.overlay);
    });
  }
  render() {
    const item = (id, label, action) => div().id(id).h(30).px(8).flex().items_center().cursor_pointer()
      .hover((s) => s.bg(P.raised)).on_click(() => action()).child(label);
    if (this.field) return v_flex().size_full().bg(P.raised).p(8).child(Input.new(this.input).h(28).text_color(P.fg));
    return v_flex().size_full().bg(P.raised).border(1).border_color(P.line2).p(5).text_size(12).text_color(P.fg)
      .child(item("brand-language", t("brand.language"), () => openOverlay({ mod: "hq", kind: "dialog", width: 340, height: 280, props: { role: "lang" } })))
      .child(item("brand-rename", t("common.rename"), () => openOverlay({ mod: "hq", kind: "popup", width: 220, height: 140, props: { role: "brandmenu", rename: true } })))
      .when(this.rename, (el) => el.child(item("brand-rename-top", t("brand.renameTop"), () => openOverlay({ mod: "hq", kind: "popup", width: 220, height: 60, props: { role: "brandmenu", field: "top" } })))
        .child(item("brand-rename-name", t("brand.renameName"), () => openOverlay({ mod: "hq", kind: "popup", width: 220, height: 60, props: { role: "brandmenu", field: "name" } }))));
  }
}

export class LangPicker {
  init(p) { this.overlay = (props() ?? p ?? {}).overlay; this.rename = (props() ?? p ?? {}).rename; }
  render() {
    return v_flex().size_full().items_center().justify_center().bg(P.raised).border(1).border_color(P.line2).p(14).gap(8)
      .child(div().text_size(16).font_semibold().text_color(P.fg).child(t("picker.title")))
      .children(languages().map((locale) => div().id(`lang-${locale.code}`).w_full().h(34).px(10).flex().items_center().cursor_pointer()
        .border(1).border_color(P.line2).rounded(4).hover((s) => s.bg(P.line))
        .on_click(() => { setLang(locale.code); if (this.overlay) closeOverlay(this.overlay); })
        .child(div().flex_1().child(locale.native)).child(div().text_color(P.dim).text_size(10).child(locale.name))));
  }
}

// ---------- status bar ----------
const keyHint = (action, fallback) => {
  const k = keys().find((b) => b.section === "global" && b.action === action)?.keys;
  if (!k) return fallback;
  const sym = { cmd: "⌘", ctrl: "⌃", shift: "⇧", alt: "⌥" };
  return k.split("-").map((p) => sym[p.toLowerCase()] ?? p.toUpperCase()).join("");
};

export class Status {
  init(_props, cx) {
    this.spotify = new SpotifyStrip();
    this.spotify.init(cx);
    // Recording clock, and the detached installer's exit code (update.status) once a second.
    cx.timer.every(1000, (cx) => {
      if (shared("hq.voice")?.status === "recording") cx.notify();
      watchUpdate(cx);
    });
  }

  render() {
    const { agents: top, spaces: sourceSpaces } = orgSources();
    const n = (s) => top.filter((a) => a.status === s).length;
    const blocked = n("blocked");
    const want = blocked ? String(blocked) : null;
    if (this.badge !== want) { this.badge = want; try { setBadge(want); } catch { /* not on this platform */ } }
    const space = sourceSpaces.find((s) => s.active);
    // The blocked count opens the waiting agents' questions, only when there are some.
    const pill = (status) =>
      (status === "blocked" && blocked > 0
        ? h_flex().id("st-blocked").cursor_pointer().tooltip(t("asks.open")).hover((s) => s.text_color(P.fg)).on_click(() => openAsks())
        : h_flex())
        .gap(6).items_center().flex_none().child(div().size(7).bg(STATUS[status])).child(`${n(status)} ${t(`status.${status}`)}`);
    const button = (id, label, action) =>
      div().id(id).px(8).h(20).flex().flex_none().items_center().border(1).border_color(P.line2).text_color(P.mut).cursor_pointer()
        .hover((s) => s.text_color(P.fg).border_color(P.accent)).on_click(action).child(label);
    const update = updateChip();
    return h_flex().size_full().items_center().gap(14).px(10).bg(P.chrome).border(1).border_color(P.line)
      .text_size(11).text_color(P.mut).overflow_hidden()
      .child(div().font_semibold().text_color(P.accent).flex_none().child(`${brand().top} ${brand().name}`))
      .child(div().flex_none().child(space?.machine ?? t("status.thisComputer")))
      .child(pill("working")).child(pill("blocked")).child(pill("done")).child(pill("idle"))
      .child(div().flex_1())
      .when(update, (el) => el.child(update))
      .child(voiceStatusButton())
      .child(this.spotify.render())
      .child(button("st-cmd", `${keyHint("app.palette", "")} ${t("status.commands")}`.trim(), () => run("app.palette")));
  }
}

// ---------- pane header ----------
const short = (cwd) => {
  if (!cwd) return "";
  const h = home();
  return cwd === h ? "~" : cwd.startsWith(h + "/") ? "~" + cwd.slice(h.length) : cwd;
};

// The role the organisation model gives this terminal ("Şef", "Frontend", ...), if any.
// Prefer a real seat over a shared-lounge stand-in; shared-only agents still count (D2).
function roleOf(terminal) {
  if (!terminal) return null;
  let stand = null;
  for (const z of org().zones) {
    for (const s of z.seats) {
      if (s.agent?.address !== terminal) continue;
      if (!s.stand) return { role: s.role, lead: s.lead };
      stand = { role: s.role, lead: s.lead };
    }
  }
  return stand;
}

const tag = (text, color) =>
  div().flex_none().px(6).h(18).flex().items_center().border(1).border_color(color + "88").bg(color + "1f")
    .text_size(9.5).font_semibold().text_color(color).child(String(text).toLocaleUpperCase(lang() === "tr" ? "tr" : "en"));

export class Pane {
  init(_props, cx) {
    this.hovered = false;
    this.editing = null; // "name" | "role" | null
    this.roleBaseline = null; // value shown when role edit opened (skip no-op Enter)
    this.roleErr = null;
    this.errGen = 0;
    this.blurGen = 0;
    this.input = InputState.new({ placeholder: "" });
    this.input.on("submit", (_e, cx) => this.commit(cx));
    this.input.on("blur", (_e, cx) => {
      if (!this.editing) return;
      const gen = ++this.blurGen;
      cx.timer.after(120, (cx) => {
        if (gen !== this.blurGen || !this.editing) return;
        this.editing = null;
        this.roleBaseline = null;
        cx.notify();
      });
    });
    cx.timer.every(1000, (cx) => {
      const p = panes().find((x) => x.pane === props()?.pane);
      if (p?.terminal && shared("hq.voice")?.terminal === p.terminal && shared("hq.voice")?.status === "recording") cx.notify();
    });
  }

  async close(cx) {
    const p = panes().find((x) => x.pane === props()?.pane);
    const terminal = props()?.terminal ?? this.terminal ?? p?.terminal;
    if (terminal) await closeVoice(terminal, cx);
  }

  start(field, value, cx) {
    if (shared("hq.demo") === true) return;
    this.blurGen += 1;
    this.editing = field;
    this.roleBaseline = field === "role" ? String(value ?? "") : null;
    this.roleErr = null;
    this.input.set_value(value ?? "");
    cx.notify();
    cx.timer.after(40, () => this.input.focus());
  }

  cancel(cx) {
    this.blurGen += 1;
    this.editing = null;
    this.roleBaseline = null;
    cx.notify();
  }

  commit(cx) {
    if (shared("hq.demo") === true) return;
    const field = this.editing;
    if (!field) return;
    const p = panes().find((x) => x.pane === props()?.pane);
    const value = this.input.value().trim().slice(0, 40);
    if (field === "name") {
      if (!value || !p) { this.cancel(cx); return; }
      run("pane.rename", { pane: p.pane, name: value });
      this.cancel(cx);
      return;
    }
    if (field === "role") {
      this.setRole(value, cx);
    }
  }

  setRole(display, cx) {
    const p = panes().find((x) => x.pane === props()?.pane);
    const raw = String(display ?? "").trim();
    if (!raw || !p?.terminal) { this.cancel(cx); return; }
    // Unchanged from open value → no write (D1). roleBaseline null = pin inferred role.
    if (this.roleBaseline != null && raw === this.roleBaseline) { this.cancel(cx); return; }
    const value = roleValue(raw, t);
    this.blurGen += 1;
    this.editing = null;
    this.roleBaseline = null;
    this.roleErr = null;
    this.errGen += 1;
    cx.notify();
    cx.spawn(async (cx) => {
      try {
      if (shared("hq.demo") === true) return;
      const r = await hc(["label", p.terminal, `org.role=${value}`]);
        const fail = hcFailMessage(r, t("agentMenu.labelFailed"));
        if (fail) throw new Error(fail);
      } catch (e) {
        this.roleErr = String(e?.message ?? e).slice(0, 80);
        try { notify({ title: t("pane.roleWriteFailed"), body: this.roleErr }); } catch { /* toast optional */ }
        cx.notify();
        const gen = ++this.errGen;
        cx.timer.after(4000, (cx) => {
          if (gen !== this.errGen || !this.roleErr) return;
          this.roleErr = null;
          cx.notify();
        });
      }
    });
  }

  render() {
    const p = panes().find((x) => x.pane === props()?.pane);
    if (!p) return div();
    this.terminal = p.terminal;
    const pane = p.pane, agent = Boolean(p.program?.agent || p.status);
    const H = 28;
    const avatar = agent
      ? div().flex_none().w(duckWidth(H)).h(H).child(duckMood(mood(p.status ?? "idle", 0), H, { species: speciesOf(p.program?.key ?? p.app) }))
      : div().flex_none().size(22).flex().items_center().justify_center().border(1).border_color(P.line2).text_size(10).text_color(P.mut).child(">_");
    const title = p.name ?? ((((p.program?.agent || p.program?.shell) && p.program.name) || p.title || p.program?.name) || "terminal");
    const seat = roleOf(p.terminal);
    const role = seat?.role ?? (p.program?.shell ? t("pane.terminal") : null);
    const shownRole = roleLabel(role, t);
    const button = (id, icon, tip, command, args) =>
      div().id(id).p(4).cursor_pointer().tooltip(tip).hover((s) => s.bg(P.raised))
        .on_click((_e, cx) => { cx.stop_propagation(); run(command, args); })
        .child(svg(ICON(icon)).size(14).text_color(P.dim));
    const editBox = (id, width) =>
      div().id(id).flex_none().w(width).h(22).px(4).border(1).border_color(P.accent).bg(P.bg)
        .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
        .on_key_down((e, cx) => {
          if (e.key === "escape" || e.keystroke === "escape") {
            cx.stop_propagation();
            this.cancel(cx);
          }
        })
        .child(Input.new(this.input).h_full().text_size(12).text_color(P.fg));
    const nameEl = this.editing === "name"
      ? editBox(`pane-edit-name-${pane}`, 170)
      : div().id(`pane-name-${pane}`).flex_none().max_w(260).truncate().px(2).font_semibold().text_color(P.fg)
          .cursor_text().hover((s) => s.bg(P.raised)).tooltip(t("pane.rename"))
          .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
          .on_click((_e, cx) => { cx.stop_propagation(); this.start("name", title, cx); })
          .child(title);
    const roleEl = this.editing === "role"
      ? h_flex().flex_none().gap(4).items_center()
          .child(editBox(`pane-edit-role-${pane}`, 100))
          .children(ROLE_CHOICES().map((r) =>
            div().id(`pane-role-${pane}-${r}`).px(5).h(18).flex().items_center().border(1).border_color(P.line2)
              .text_size(9.5).text_color(P.mut).cursor_pointer().hover((s) => s.text_color(P.fg).border_color(P.accent))
              .on_mouse_down("left", (_e, cx) => { cx.stop_propagation(); this.setRole(r, cx); })
              .child(r)))
      : role
        ? tag(shownRole, seat?.lead ? P.yellow : P.blue)
            .id(`pane-role-${pane}`)
            .cursor_pointer()
            .tooltip(t("pane.changeRole"))
            .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
            .on_click((_e, cx) => {
              cx.stop_propagation();
              if (!p.terminal || !agent) return;
              const raw = terminals().find((t) => t.address === p.terminal)?.labels?.["org.role"];
              const trimmed = raw && String(raw).trim();
              const shown = trimmed ? roleLabel(trimmed, t) : t("org.role.lead");
              this.start("role", shown, cx);
              // No org.role yet: allow "Şef" chip to pin inferred lead (baseline would match otherwise).
              if (!trimmed) this.roleBaseline = null;
            })
        : null;
    return h_flex().id(`pane-head-${pane}`).size_full().px(10).gap(9).items_center().bg(P.panel).border_b(1).border_color(P.line).text_size(12)
      .on_hover((hovered, cx) => { this.hovered = hovered; cx.notify(); })
      .on_click(() => run("pane.focus", { pane }))
      .child(avatar)
      .child(nameEl)
      .when(Boolean(roleEl), (el) => el.child(roleEl))
      .when(Boolean(this.roleErr), (el) => el.child(
        div().flex_none().max_w(160).truncate().text_size(10).text_color(P.red).tooltip(this.roleErr).child(this.roleErr)))
      .child(div().flex_1().min_w(0).truncate().text_size(11).text_color(P.dim).child(short(p.cwd)))
      .when(Boolean(p.branch), (el) => el.child(div().flex_none().text_size(11).text_color(P.mut).child(p.branch)))
      .when(Boolean(p.status), (el) => el.child(tag(t(`status.${p.status}`), p.status === "idle" ? P.dim : STATUS[p.status])))
      .when(Boolean(agent && p.terminal), (el) => el.child(voiceButton(p.terminal, pane)))
      .when(this.hovered, (el) => el
        .when(Boolean(agent && p.terminal), (row) => row.child(
          div().id(`ph-move-${pane}`).px(5).cursor_pointer().tooltip(t("pane.moveAgent")).text_color(P.mut)
            .hover((s) => s.text_color(P.accent).bg(P.raised))
            .on_click((_e, cx) => {
              cx.stop_propagation();
              openAgentMenu({ address: p.terminal, name: title });
            })
            .child("⇄")))
        .child(button(`ph-r-${pane}`, "split-right", t("pane.splitRight"), "pane.split", { direction: "right", pane }))
        .child(button(`ph-d-${pane}`, "split-down", t("pane.splitDown"), "pane.split", { direction: "down", pane }))
        .child(button(`ph-z-${pane}`, p.zoomed ? "unzoom" : "zoom", p.zoomed ? t("pane.zoomOut") : t("pane.zoomIn"), "pane.zoom", { pane }))
        .child(button(`ph-x-${pane}`, "close", t("pane.close"), "pane.close", { pane })));
  }
}
