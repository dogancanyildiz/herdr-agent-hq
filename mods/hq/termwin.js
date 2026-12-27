// The floating window with a card's real terminal: one window, whose content follows the card pressed last.
import { div } from "gpui-kit";
import { h_flex } from "gpui-base";
import { checking, closeOverlay, openOverlay, props, run, shared } from "herdr";
import { P } from "./kit.js";
import { activeScreen, show } from "./nav.js";
import { t } from "./i18n/index.js";

let open = null;
const demo = () => shared("hq.demo") === true;

export function openTerminal({ address, title, project, agent, tab }) {
  if (demo()) return;
  open = openOverlay({ kind: "window", key: "hq-terminal", width: 0.7, height: 0.7, layout: { id: "hq-term", type: "column", background: "surface", children: [
    { id: "hq-term-bar", type: "block", size: { px: 32 }, content: { mod: "hq", props: { role: "termbar", address, title, project, agent, tab } } },
    { id: "hq-term-body", type: "block", size: { weight: 1 }, content: { terminal: address } },
  ] } });
  run("pane.focus", { terminal: address }); // a new window does not take the keyboard
}
export function closeTerminal() { if (open) closeOverlay(open); open = null; }

// The window goes first: pane.focus would otherwise pick the terminal inside it.
export function goToTab({ address, agent, tab }) {
  if (demo()) return;
  closeTerminal();
  show("workview");
  if (agent) return void run("agent.focus", { terminal: address });
  if (tab) run("tab.select", { id: tab });
  run("pane.focus", { terminal: address });
}

export class TermBar {
  init(p, cx) {
    this.p = props() ?? p ?? {};
    if (checking()) return;
    // The window belongs to the canvas and is real: leaving the screen or turning sample data on closes it.
    cx.timer.every(300, () => { if (this.p.overlay && (activeScreen() !== "canvas" || demo())) closeOverlay(this.p.overlay); });
  }

  render() {
    const p = this.p;
    const button = (id, label, act) => div().id(id).px(8).h(22).flex().items_center().border(1).border_color(P.line2).cursor_pointer().hover((s) => s.border_color(P.accent))
      .on_mouse_down("left", (_e, cx) => cx.stop_propagation()).on_click(act).child(label);
    return h_flex().id("term-bar").size_full().items_center().gap(8).px(10).bg(P.chrome).border_b(1).border_color(P.line).text_size(12).text_color(P.fg)
      .child(div().font_semibold().child(p.title ?? "")).child(div().flex_1().min_w(0).truncate().text_color(P.mut).child(p.project ?? ""))
      .child(button("term-tab", t("canvas.goToTab"), () => { if (p.overlay) closeOverlay(p.overlay); goToTab(p); }))
      .child(button("term-close", "×", () => { if (p.overlay) closeOverlay(p.overlay); }));
  }
}
