// Pure value shaping for the Ops board.
/** The worst thing the 24-hour marks say; null without marks. */
export function dayVerdict(history) {
  if (!history?.length) return null;
  return history.includes("down") ? "outage" : history.includes("warn") ? "warning" : history.includes("gap") ? "gap" : "ok";
}

/** When a job runs: [i18n key, n]. A job whose last run is unknown only has its interval. */
export function jobWhen(job) {
  if (job.in_hours == null) return job.interval_hours >= 1 ? ["ops.everyHours", Math.round(job.interval_hours)] : ["ops.everyMinutes", Math.round(job.interval_hours * 60)];
  const minutes = Math.max(0, Math.round(job.in_hours * 60));
  return minutes < 60 ? ["ops.inMinutes", minutes] : ["ops.inHours", Math.round(minutes / 60)];
}

export function alertMessage(alert, translate) {
  const legacyDisk = /^disk %(\d+), eşik %(\d+)$/.exec(alert?.text ?? "");
  if (legacyDisk) return translate("ops.alert.diskThreshold", { value: legacyDisk[1], threshold: legacyDisk[2] });
  return alert?.text ?? translate(`ops.alert.${alert?.code}`, { value: alert?.value, threshold: alert?.threshold });
}

export function scheduledJobsEmpty(jobs) { return Array.isArray(jobs) && jobs.length === 0; }
export function scheduledJobsLoading(jobs) { return jobs == null; }

// hq-facts.json: { items: [{ name, kind: "backup" | "cert" | "other", ok, at, expires?, note?, fresh_h? }] }.
export function parseFacts(text) {
  let raw; try { raw = JSON.parse(text ?? "null"); } catch { return []; }
  const time = (v) => { const ms = typeof v === "number" ? v : Date.parse(v); return Number.isFinite(ms) ? ms : null; };
  return (Array.isArray(raw?.items) ? raw.items : []).filter((x) => x && typeof x.name === "string" && time(x.at) != null).slice(0, 30)
    .map((x) => ({ name: x.name.slice(0, 60), kind: ["backup", "cert"].includes(x.kind) ? x.kind : "other", ok: x.ok === true, at: time(x.at), expires: time(x.expires), note: typeof x.note === "string" ? x.note.slice(0, 120) : null, fresh_h: x.fresh_h > 0 ? Number(x.fresh_h) : 26 }));
}
// "stale" wins over "ok": an old good result says nothing about now. A certificate warns three weeks ahead: automatic renewal usually comes 30 days before the end.
export function factState(f, now) {
  if (!f.ok || (f.expires != null && f.expires <= now)) return "bad";
  if (now - f.at > f.fresh_h * 3600e3) return "stale";
  return f.expires != null && f.expires - now < 21 * 864e5 ? "soon" : "ok";
}
