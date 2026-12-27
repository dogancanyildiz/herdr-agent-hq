// Pure helpers for usage and savings boards. No gpui, no herdr — node --test friendly.

const DAY_MS = 864e5;
const WEEK_MS = 7 * DAY_MS;
const HOUR_MS = 3600e3;
const PROVIDER_ORDER = ["claude", "codex", "agy", "copilot"];
const DAY_IDS = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"];
/**
 * Period wording is locale supplied by the caller.
 */
export function periodWords(limit, format) {
  const dur = Number(limit?.duration_ms);
  const days = Number(limit?.days) || (dur > 0 ? dur / DAY_MS : null);
  return format ? format({ ...limit, days }) : { days };
}

export function quotaLabel(limit, t) {
  if (limit?.label) return limit.label;
  if (limit?.scope === "other_models") return t("quota.otherWeekly");
  if (limit?.role === "model" && limit.scope) return t("quota.model", { scope: limit.scope });
  if (limit?.role === "session" || Number(limit?.duration_ms) <= 6 * 3600e3) return t("quota.session");
  if (limit?.days) return t("quota.days", { days: limit.days });
  return t("quota.week");
}

/** Colour band for a weekly forecast percent. */
export function forecastTone(forecast) {
  if (forecast >= 100) return "red";
  if (forecast >= 90) return "yellow";
  return "green";
}

/** Big headline for one provider's weekly forecast. */
export function forecastTitle(shortName, forecast, words, t, percentDative = () => "") {
  const n = Math.round(Number(forecast) || 0);
  return t(n >= 90 ? "boards.forecastHigh" : "boards.forecastLow", {
    provider: shortName, period: words.accusative, value: n,
    suffix: percentDative(n),
  });
}

/** Sub line under the forecast headline: daily burn vs equal-pace budget. */
export function paceSubline(used, elapsed, forecast, words, t, percentDative = () => "") {
  const span = Number(words.days) > 0 ? Number(words.days) : 7;
  const days = ((Number(elapsed) || 0) / 100) * span;
  const daily = days > 0 ? (Number(used) || 0) / days : 0;
  const budget = 100 / span;
  const d = Math.round(daily);
  const b = Math.round(budget);
  return t(forecast >= 100 ? "boards.paceHigh" : forecast >= 90 ? "boards.paceNear" : "boards.paceGood", {
    daily: d, budget: b, suffix: percentDative(b), period: words.noun,
  });
}

/** Strip note: used vs equal-pace position (elapsed). */
export function paceNote(used, elapsed, t) {
  const u = Number(used) || 0;
  const e = Number(elapsed) || 0;
  const d = Math.round(Math.abs(u - e));
  return t(u > e ? "boards.paceAbove" : u < e ? "boards.paceBelow" : "boards.paceEqual", { value: d });
}

export function shortProviderName(name) {
  return String(name || "").replace(/ Code$/i, "").split(/\s+/)[0] || name;
}

/**
 * ok providers that have a weekly role, preferred order then the rest.
 * Pure — usage.js and tests share this.
 */
export function usageProviders(quota) {
  const list = (quota?.providers || []).filter((p) => {
    if (!p?.ok) return false;
    return (p.limits || []).some((l) => l?.role === "weekly");
  });
  const out = [];
  for (const id of PROVIDER_ORDER) {
    const p = list.find((x) => x.id === id);
    if (p) out.push(p);
  }
  for (const p of list) {
    if (!out.includes(p)) out.push(p);
  }
  return out;
}

/** tokens.weekly[providerId] or null. */
export function providerWeek(tokens, providerId) {
  return tokens?.weekly?.[providerId] ?? null;
}

/**
 * Project slice widths (integers) that sum to `used`, from weekly bucket token totals.
 * Empty/null buckets are skipped.
 */
export function sliceShares(buckets, used) {
  const filled = (buckets || []).filter(Boolean);
  if (!filled.length) return [];
  const n = filled[0].length;
  const sums = Array(n).fill(0);
  for (const b of filled) for (let i = 0; i < n; i++) sums[i] += b[i] || 0;
  const total = sums.reduce((a, b) => a + b, 0);
  const target = Math.round(Number(used) || 0);
  if (total <= 0 || target <= 0) return sums.map(() => 0);
  const raw = sums.map((s) => (s / total) * target);
  const out = raw.map(Math.floor);
  let rem = target - out.reduce((a, b) => a + b, 0);
  const order = raw.map((v, i) => [v - out[i], i]).sort((a, b) => b[0] - a[0]);
  for (let k = 0; k < rem; k++) out[order[k % order.length][1]]++;
  return out;
}

/**
 * Cumulative per-project series in quota-percent units for stackedAreas.
 * Each layer[k][i] is project k's running share of `usedPct` at filled step i (incl. origin 0).
 */
export function cumulativeLayers(buckets, usedPct) {
  const list = buckets || [];
  const n = list.length;
  const first = list.find(Boolean);
  if (!first) return { series: [], filled: 0, n, nowFrac: 0 };
  const nProj = first.length;
  const running = Array(nProj).fill(0);
  const layers = Array.from({ length: nProj }, () => [0]);
  let filled = 0;
  for (const b of list) {
    if (!b) break;
    filled++;
    for (let k = 0; k < nProj; k++) running[k] += b[k] || 0;
    for (let k = 0; k < nProj; k++) layers[k].push(running[k]);
  }
  const grand = running.reduce((a, b) => a + b, 0) || 1;
  const used = Number(usedPct) || 0;
  return {
    series: layers.map((L) => L.map((v) => (v / grand) * used)),
    filled,
    n,
    nowFrac: n > 0 ? filled / n : 0,
  };
}

/**
 * Axis tick labels for a usage strip.
 * ≤8 day windows → weekday names; longer → day-of-month from duration / buckets.
 */
export function weekDayLabels(startMs, opts = {}) {
  const ticks = 8;
  const bucketCount = opts.bucketCount ?? (Array.isArray(opts.buckets) ? opts.buckets.length : null);
  const bucketMs = Number(opts.bucketMs) > 0 ? Number(opts.bucketMs) : 3 * HOUR_MS;
  const durationMs = Number(opts.durationMs) > 0
    ? Number(opts.durationMs)
    : (bucketCount != null ? bucketCount * bucketMs : WEEK_MS);
  if (durationMs <= 8 * DAY_MS) {
    const start = new Date(startMs).getDay();
    return Array.from({ length: ticks }, (_, i) => DAY_IDS[(start + i) % 7]);
  }
  const span = Math.max(durationMs, DAY_MS);
  return Array.from({ length: ticks }, (_, i) => {
    const t = Number(startMs) + (span * i) / (ticks - 1);
    return String(new Date(t).getDate());
  });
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
