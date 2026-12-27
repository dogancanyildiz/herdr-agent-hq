// `el` makes a new element each time: gpui takes an element only once.
// When a number was read, said beside it. Three missed reads make it stale: it must not look current any more.
import { div } from "gpui-kit";
import { P } from "./kit.js";
import { span } from "./projects.js";
import { t } from "./i18n/index.js";

export function measured(at, every, now) {
  if (!at) return { stale: false, el: () => null };
  const age = Math.max(0, now - at), stale = age > 3 * every;
  const text = age < 60e3 ? t("measured.now") : t(stale ? "measured.stale" : "measured.ago", { time: span(age) });
  return { stale, el: () => div().flex_none().text_color(stale ? P.yellow : P.mut).child(text) };
}
