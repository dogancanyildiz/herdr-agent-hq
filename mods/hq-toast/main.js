// Notifications with optional command actions.

import { View, div, image } from "gpui-kit";
import { v_flex, h_flex } from "gpui-base";
import { props, closeOverlay, run, shared } from "herdr";
import { P } from "./palette.js";
const STRINGS = { en: { error: "ERROR", warning: "WARNING", success: "DONE", info: "INFO", copied: "COPIED", copy: "COPY", login: "Login required for {name}" }, tr: { error: "HATA", warning: "UYARI", success: "TAMAM", info: "BİLGİ", copied: "KOPYALANDI", copy: "KOPYALA", login: "{name} için giriş gerekli" } };
const text = (key) => (STRINGS[shared("hq.lang")] ?? STRINGS.en)[key];

const FONT = "Geist"; // toasts are overlays: they do not get the layout's ui_font
const LEVEL_CONFIG = {
  error: { color: P.red },
  warning: { color: P.yellow },
  success: { color: P.green },
  info: { color: P.blue },
};

export default class Toast extends View {
  render(cx) {
    const p = props() ?? {};
    const lvl = LEVEL_CONFIG[p.level] ?? LEVEL_CONFIG.info;
    const badge = text(p.level in LEVEL_CONFIG ? p.level : "info");
    const login = /^([a-z0-9][a-z0-9_.-]{0,31}) needs login; run hc machine login \1$/.exec(p.body ?? "");
    const command = login ? `hc machine login ${login[1]}` : null;

    return h_flex()
      .id("hq-toast")
      .size_full()
      .relative()
      .bg(P.panel).border(1).border_color(P.line2).rounded(7)
      .cursor_pointer()
      .hover((s) => s.opacity(0.96))
      .on_click(() => {
        if (p.action?.name) run(p.action.name, p.action.args ?? {});
        closeOverlay(p.overlay);
      })
      .child(
        h_flex()
          .relative()
          .size_full()
          .px(12)
          .py(8)
          .gap(10)
          .items_center()
          .child(
            p.icon
              ? image(p.icon).w(18).h(18).flex_none()
              : h_flex()
                  .gap(5)
                  .items_center()
                  .flex_none()
                  .child(div().size(7).rounded(4).bg(lvl.color))
                  .child(
                    div()
                      .px(5)
                      .py(2)
                      .bg(P.raised)
                      .rounded(4)
                      .font_bold()
                      .text_size(9)
                      .text_color(lvl.color)
                      .child(badge),
                  ),
          )
          .child(
            v_flex()
              .flex_1()
              .min_w(0)
              .overflow_hidden()
              .gap(1)
              .child(
                div()
                  .truncate()
                  .font_bold()
                  .text_size(11.5)
                  .text_color(lvl.color)
                  .child(login ? text("login").replace("{name}", login[1]) : p.title ?? ""),
              )
              .when(!login && Boolean(p.body), (el) =>
                el.child(
                  div()
                    .truncate()
                    .text_size(10)
                    .text_color(P.mut)
                    .child(p.body ?? ""),
                ),
              )
              .when(Boolean(login), (el) =>
                el.child(
                  h_flex()
                    .gap(8)
                    .items_center()
                    .child(
                      div()
                        .flex_1()
                        .min_w(0)
                        .truncate()
                        .tooltip(command)
                        .font_family(FONT)
                        .text_size(10)
                        .text_color(P.mut)
                        .child(command),
                    )
                    .child(
                      h_flex()
                        .id("toast-login-copy")
                        .relative()
                        .h(22)
                        .px(6)
                        .items_center()
                        .bg(P.raised).border(1).border_color(P.line2).rounded(4)
                        .cursor_pointer()
                        .hover((s) => s.text_color(P.fg))
                        .on_click((_e, cx) => {
                          cx.stop_propagation();
                          cx.write_to_clipboard(command);
                          this.copied = true;
                          cx.notify();
                        })
                        .child(
                          div()
                            .font_bold()
                            .text_size(9)
                            .text_color(this.copied ? P.green : P.blue)
                            .child(this.copied ? text("copied") : text("copy")),
                        ),
                    ),
                ),
              ),
          ),
      );
  }
}
