// Popup: start an agent, or a plain terminal, in one project. No role is asked; the card's right-click menu sets it.
import { div } from "gpui-kit";
import { v_flex } from "gpui-base";
import { checking, closeOverlay, exec, knownAgents, openOverlay, props, shared, spaces } from "herdr";
import { withAccounts } from "./accounts.js";
import { P } from "./kit.js";
import { t } from "./i18n/index.js";

export function openHire(space) {
  if (space && shared("hq.demo") !== true) openOverlay({ mod: "hq", kind: "popup", width: 260, height: 340, props: { role: "hire", space } });
}

export class Hire {
  init(p, cx) {
    const pr = props() ?? p ?? {};
    this.space = pr.space; this.overlay = pr.overlay;
    this.list = null; this.busy = false; this.err = null;
    if (checking() || shared("hq.demo") === true) return;
    cx.spawn(async (cx) => {
      try {
        const list = (await knownAgents()).filter((a) => a.installed), away = (spaces() || []).find((s) => s.id === this.space)?.machine != null;
        this.list = away ? list : withAccounts(list, shared("hq.quota")); // the aliases are this computer's
      } catch (e) { this.list = []; this.err = String(e?.message ?? e); }
      cx.notify();
    });
  }

  // `argv` null: the space's own shell.
  start(name, argv, cx) {
    if (this.busy || !this.space || shared("hq.demo") === true) return;
    this.busy = true; this.err = null;
    cx.notify();
    cx.spawn(async (cx) => {
      try {
        const r = await exec("herdr-app", ["do", "tab.new", "--space", this.space, ...(argv ? ["--name", name, "--argv", JSON.stringify(argv)] : []), "--focus", "false"]);
        if (r.code) throw new Error(String(r.stderr || r.stdout || `exit ${r.code}`).trim());
        if (this.overlay) closeOverlay(this.overlay);
      } catch (e) { this.err = String(e?.message ?? e); }
      this.busy = false;
      cx.notify();
    });
  }

  render() {
    const item = (id, label, argv) => div().id(id).px(10).py(8).border(1).border_color(P.line).bg(P.raised).cursor_pointer()
      .hover((s) => s.border_color(P.accent)).on_click((_e, cx) => this.start(label, argv, cx)).child(label);
    return v_flex().id("hire").size_full().overflow_y_scrollbar().p(12).gap(6).bg(P.chrome).text_size(12).text_color(P.fg)
      .child(div().font_semibold().child(t("canvas.hireTitle")))
      .when(Boolean(this.err), (el) => el.child(div().text_color(P.red).child(this.err)))
      .children((this.list ?? []).map((a) => item(`hire-${a.key}`, a.name ?? a.key, a.run)))
      .when(this.list?.length === 0 && !this.err, (el) => el.child(div().text_color(P.dim).child(t("floor.noAgents"))))
      .child(item("hire-terminal", t("canvas.terminal"), null));
  }
}
