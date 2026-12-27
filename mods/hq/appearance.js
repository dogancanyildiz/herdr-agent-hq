// Light / dark: `appearance` in the person's settings.json is Herdr's own switch and applies live, app-wide.
import { appHome, notify, readTextFile, run, setShared, settings, shared, writeTextFile } from "herdr";
import { t } from "./i18n/index.js";

export const THEMES = [
  { id: "agent-hq-ice", light: true }, { id: "agent-hq-paper", light: true }, { id: "agent-hq-white", light: true },
  { id: "agent-hq-night", light: false }, { id: "agent-hq-macchiato", light: false }, { id: "agent-hq-emerald", light: false },
];
// Terminal programs pick their own colours, often for a dark background. In light mode Herdr is asked to
// darken the ones that would not read; the person's own value comes back with dark mode.
const LIGHT_CONTRAST = 3;

const parse = (text) => {
  const value = JSON.parse(text ?? "{}");
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error(t("theme.badSettings"));
  return value;
};
const put = (obj, key, value) => {
  const next = { ...obj };
  if (value == null) delete next[key]; else next[key] = value;
  return JSON.stringify(next, null, 2) + "\n";
};

export const withAppearance = (text, mode) => put(parse(text), "appearance", mode);

// The settings text and what to remember for the way back, or null when there is nothing to do.
export function withContrast(text, dark, was) {
  const obj = parse(text), value = obj.minimum_contrast ?? null;
  if (!dark) return was || (value ?? 1) >= LIGHT_CONTRAST ? null : { text: put(obj, "minimum_contrast", LIGHT_CONTRAST), was: { value } };
  if (!was) return null;
  return { text: value === LIGHT_CONTRAST ? put(obj, "minimum_contrast", was.value) : text, was: null };
}

// Read, change, write; writeTextFile refuses a stale snapshot, so another writer's change is read again, not lost.
export async function editSettings(change) {
  const path = `${appHome()}/settings.json`;
  for (let attempt = 0; ; attempt += 1) {
    const text = await readTextFile(path), next = change(text);
    if (next == null || next === text) return;
    try { await writeTextFile(path, next, text); return; } catch (e) { if (attempt >= 2) throw e; }
  }
}

const guarded = async (work) => {
  try { await work(); } catch (e) { notify({ title: t("theme.failed"), body: String(e?.message ?? e), level: "error" }); }
};

// mode: "light", "dark", or null to follow the system.
export const setMode = (mode) => guarded(() => editSettings((text) => withAppearance(text, mode)));

export async function pickTheme({ id, light }) {
  run("app.theme", { name: id });
  if (light === Boolean(settings()?.dark)) await setMode(light ? "light" : "dark");
}

export const syncContrast = () => guarded(async () => {
  const dark = Boolean(settings()?.dark);
  let out = null;
  await editSettings((text) => { out = withContrast(text, dark, shared("hq.contrastWas") ?? null); return out?.text; });
  if (out) setShared("hq.contrastWas", out.was);
});
