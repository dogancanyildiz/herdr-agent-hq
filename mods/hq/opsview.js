// Pure value shaping for the Ops board.
export function metricValue(value) {
  return value == null ? null : Math.max(0, Math.min(100, Number(value) || 0));
}

export function cpuSegments(values) {
  const n = values.length;
  const segments = [];
  let segment = [];
  values.forEach((value, i) => {
    if (value == null) {
      if (segment.length) segments.push(segment);
      segment = [];
    } else {
      segment.push([n > 1 ? i / (n - 1) : 0, Math.max(0, Math.min(1, value / 100))]);
    }
  });
  if (segment.length) segments.push(segment);
  return segments;
}

export function alertMessage(alert, translate) {
  const legacyDisk = /^disk %(\d+), eşik %(\d+)$/.exec(alert?.text ?? "");
  if (legacyDisk) return translate("ops.alert.diskThreshold", { value: legacyDisk[1], threshold: legacyDisk[2] });
  return alert?.text ?? translate(`ops.alert.${alert?.code}`, { value: alert?.value, threshold: alert?.threshold });
}

export function scheduledJobsEmpty(jobs) { return Array.isArray(jobs) && jobs.length === 0; }
export function scheduledJobsLoading(jobs) { return jobs == null; }
