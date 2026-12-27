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
