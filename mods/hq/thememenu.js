// Popup: the six Agent HQ themes and "follow the Mac" (nav ▾ beside the light/dark button).
import { div } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { appHome, checking, openOverlay, readTextFile, settings, themes } from "herdr";
import { P, cap } from "./kit.js";
import { THEMES, pickTheme, setMode } from "./appearance.js";
import { t } from "./i18n/index.js";

export const openThemes = () => openOverlay({ mod: "hq", kind: "popup", width: 260, height: 330, props: { role: "theme" } });

export class ThemeMenu {
  init(_p, cx) {
    this.system = false;
    if (!checking()) this.read(cx);
  }

  read(cx) {
    cx.spawn(async (cx) => {
      try { this.system = !JSON.parse((await readTextFile(`${appHome()}/settings.json`)) ?? "{}").appearance; } catch { this.system = false; }
      cx.notify();
    });
  }

  row(id, label, on, colors, act) {
    return h_flex().id(id).h(32).px(8).gap(8).items_center().cursor_pointer().hover((s) => s.bg(P.line))
      .on_click((_e, cx) => cx.spawn(async (cx) => { await act(); this.read(cx); }))
      .child(div().w(12).text_color(P.accent).child(on ? "✓" : ""))
      .child(div().flex_1().child(label))
      .children(colors.filter(Boolean).map((c) => div().w(14).h(14).border(1).border_color(P.line2).bg(c)));
  }

  render() {
    const s = settings() ?? {}, installed = new Map(themes().map((x) => [x.name, x.colors]));
    const group = (light) => THEMES.filter((x) => x.light === light && installed.has(x.id)).map((x) => {
      const c = installed.get(x.id);
      return this.row(`theme-${x.id}`, t(`theme.${x.id.slice(9)}`), x.id === (light ? s.theme_light : s.theme_dark), [c.canvas, c.accent, c.done], () => pickTheme(x));
    });
    return v_flex().size_full().bg(P.raised).border(1).border_color(P.line2).p(6).text_size(12).text_color(P.fg)
      .child(div().px(8).py(4).child(cap(t("theme.light")))).children(group(true))
      .child(div().px(8).py(4).child(cap(t("theme.dark")))).children(group(false))
      .child(div().h(1).my(4).bg(P.line2))
      .child(this.row("theme-system", t("theme.system"), this.system, [], () => setMode(null)));
  }
}
