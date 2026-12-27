import { shared, setShared } from "herdr";
import locales from "./locales.js";

const english = locales.find((locale) => locale.code === "en");
export const lang = () => shared("hq.lang") ?? null;
export const setLang = (code) => { if (locales.some((locale) => locale.code === code)) setShared("hq.lang", code); };
export const languages = () => locales.map(({ code, name, native }) => ({ code, name, native }));
export const fmt = (key, ...args) => (locales.find((locale) => locale.code === lang())?.fmt?.[key] ?? english.fmt?.[key] ?? ((value) => value))(...args);

// <pure>
export function translate(locale, fallback, key, params = {}) {
  let value = locale?.strings?.[key] ?? fallback?.strings?.[key] ?? key;
  if (value && typeof value === "object") { const plural = locale?.plural ?? fallback?.plural ?? ((n) => n === 1 ? "one" : "other"); value = value[plural(params?.n)] ?? value.other; }
  return String(value).replace(/\{([^}]+)\}/g, (_, name) => params?.[name] ?? `{${name}}`);
}
// </pure>

export const t = (key, params) => translate(locales.find((locale) => locale.code === lang()), english, key, params);

// Capitals in the shown language. Herdr's JavaScript ignores the locale argument, so Turkish i and ı go by hand.
export const upper = (text) => (lang() === "tr" ? String(text).replace(/i/g, "İ").replace(/ı/g, "I") : String(text)).toUpperCase();
