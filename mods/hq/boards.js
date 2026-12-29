// Pure helpers for the usage and savings boards. No gpui, no herdr: node --test friendly.

const DAY_MS = 864e5, HOUR_MS = 3600e3;
const DAY_IDS = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"];

export function shortProviderName(name) {
  const [own, account] = String(name || "").split(" · "), short = own.replace(/ Code$/i, "").split(/\s+/)[0] || name;
  return account ? `${short} · ${account}` : short;
}

/**
 * Reset countdown, formatted by the selected locale.
 */
export function resetLabel(resetsAt, now, t) {
  const ms = Number(resetsAt) - Number(now);
  if (!(ms > 0)) return t("boards.resetNow");
  if (ms < DAY_MS) {
    const h = Math.floor(ms / HOUR_MS);
    let m = Math.round((ms % HOUR_MS) / 60000);
    if (m === 60) return t("boards.resetHoursMinutes", { hours: h + 1, minutes: 0 });
    if (h <= 0) return t("boards.resetMinutes", { minutes: m });
    return t("boards.resetHoursMinutes", { hours: h, minutes: m });
  }
  const d = new Date(resetsAt);
  const hh = String(d.getHours()).padStart(2, "0");
  const mm = String(d.getMinutes()).padStart(2, "0");
  return t("boards.resetAt", { weekday: t(`boards.weekday.${DAY_IDS[d.getDay()]}`), time: `${hh}:${mm}` });
}

/** One value per calendar day up to the day of `at`; a day the source left out is a zero. At most `n` days, from the first known one. */
export function dailySeries(daily, at, n = 30) {
  const saved = new Map((daily ?? []).map((d) => [d.date, Number(d.saved) || 0]));
  const first = [...saved.keys()].sort()[0], end = new Date(at), out = [];
  for (let i = n - 1; i >= 0; i--) {
    const day = new Date(end.getFullYear(), end.getMonth(), end.getDate() - i);
    const key = `${day.getFullYear()}-${String(day.getMonth() + 1).padStart(2, "0")}-${String(day.getDate()).padStart(2, "0")}`;
    if (key >= first) out.push({ day, saved: saved.get(key) ?? 0 });
  }
  return out;
}

/** Agents whose setup is incomplete: [{ agent, missing: [[tool, level]] }]. One with none of the tools is not set up at all, so it is left out. */
export function setupGaps(coverage) {
  return (coverage ?? []).filter(({ agent, ...tools }) => Object.values(tools).some((level) => level !== "none"))
    .map(({ agent, ...tools }) => ({ agent, missing: Object.entries(tools).filter(([, level]) => level === "none" || level === "partial") }))
    .filter((r) => r.missing.length);
}
