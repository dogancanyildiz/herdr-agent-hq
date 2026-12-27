// Pure helpers shared by the SKILLSHARE and OPS boards. No gpui, no herdr.

/** Semver-ish compare: "0.9" < "0.10", "0.33.0" < "0.35.0". Returns -1 | 0 | 1. */
export function compareVersions(a, b) {
  const pa = String(a ?? "0").split(".").map((x) => Number(x) || 0);
  const pb = String(b ?? "0").split(".").map((x) => Number(x) || 0);
  const n = Math.max(pa.length, pb.length);
  for (let i = 0; i < n; i++) {
    const x = pa[i] ?? 0, y = pb[i] ?? 0;
    if (x < y) return -1;
    if (x > y) return 1;
  }
  return 0;
}

/** Summary of synced targets. */
export function equalitySentence(targets, t) {
  const list = targets ?? [];
  const bad = list.filter((t) => !t.synced).length;
  return t(bad === 0 ? "panels.targetsAll" : "panels.targetsSome", { count: bad === 0 ? list.length : bad });
}

/** Strip trailing .0 segments for display: 0.35.0 → 0.35. */
export function shortVersion(v) {
  return String(v ?? "").replace(/(\.0)+$/, "");
}

/** Bar widths 0..100, scaled to the largest tokens value. */
export function contextBarRatios(items) {
  const list = items ?? [];
  const max = Math.max(0, ...list.map((x) => x.tokens ?? 0));
  return list.map((x) => (max > 0 ? (100 * (x.tokens ?? 0)) / max : 0));
}

export function alertValue(a) {
  if (a?.value != null && !Number.isNaN(Number(a.value))) return Number(a.value);
  const m = String(a?.text ?? "").match(/%(\d+(?:[.,]\d+)?)/);
  return m ? Number(m[1].replace(",", ".")) : 0;
}

/** Prefer down or unreachable over warn; same level → highest numeric value. */
export function pickAlert(alerts) {
  const list = alerts ?? [];
  if (!list.length) return null;
  const rank = (a) => (a.level === "down" || a.code === "machineUnreachable" ? 2 : a.level === "warn" ? 1 : 0);
  return list.reduce((best, a) => {
    const d = rank(a) - rank(best);
    if (d > 0) return a;
    if (d < 0) return best;
    return alertValue(a) > alertValue(best) ? a : best;
  });
}

/** Localized elapsed time for the last sync. */
export function hoursAgo(then, now = Date.now(), t) {
  const h = Math.max(0, Math.floor((now - then) / 3600e3));
  if (h === 0) return t("panels.justNow");
  if (h === 1) return t("panels.hourAgo");
  return t("panels.hoursAgo", { count: h });
}

export function versionHeadline(version, t) {
  const cli = version?.cli ?? "", latest = version?.latest ?? "";
  if (compareVersions(latest, cli) > 0) {
    return { ready: true, title: t("panels.versionReady", { latest: shortVersion(latest) }), sub: t("panels.versionInstalled", { version: shortVersion(cli) }) };
  }
  return { ready: false, title: t("panels.versionCurrent", { version: shortVersion(cli) || "—" }), sub: t("panels.sameVersion") };
}

export function clock(at) {
  const d = new Date(at);
  const p = (n) => String(n).padStart(2, "0");
  return `${p(d.getHours())}:${p(d.getMinutes())}`;
}

/**
 * Skillshare source blurb. Omits the last-sync clause when lastSync is null/undefined.
 */
export function distributionSubline(source, lastSync, now = Date.now(), t) {
  const src = source ?? {};
  const base = t("panels.skillsPlugins", { skills: src.skills ?? 0, plugins: src.plugins ?? 0 });
  if (lastSync == null) return base;
  return `${base} ${t("panels.lastSync", { ago: hoursAgo(lastSync, now, t) })}`;
}
