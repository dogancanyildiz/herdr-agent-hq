// How long each project's agents worked and how long they waited for you, per local day. Herdr keeps no such
// history, so data.js samples the live states. Only space names, internal addresses and durations are kept,
// never terminal text. Pure: no gpui, no herdr.
export const SAMPLE_MS = 30e3;
export const GAP_MS = 90e3; // a longer silence means sleep or a closed app: that time is not counted
export const KEEP_DAYS = 14;

const midnight = (ms, back = 0) => { const d = new Date(ms); d.setHours(0, 0, 0, 0); d.setDate(d.getDate() - back); return d.getTime(); };
export const dayKey = (ms) => { const d = new Date(ms); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; };

/**
 * The record after one more sample: { at, days: { [day]: { [space]: { working, blocked, longest } } }, open }.
 * `open` holds each still waiting agent's wait so far, so `longest` spans samples. `agents`: Herdr's agents().
 */
export function recordWaits(prev, agents, now) {
  const last = prev?.at, passed = now - last, from = passed > 0 && passed <= GAP_MS ? last : now;
  const oldest = dayKey(midnight(now, KEEP_DAYS - 1)), today = midnight(now), days = {}, open = {};
  for (const [day, spaces] of Object.entries(prev?.days ?? {})) if (day >= oldest) days[day] = { ...spaces };
  for (const a of agents ?? []) {
    if (a.status !== "working" && a.status !== "blocked") continue;
    // The state may have begun inside this interval; the part before it belonged to another state.
    const began = Math.min(now, Math.max(from, a.since ?? from));
    let wait = a.since > last ? 0 : prev?.open?.[a.address] ?? 0;
    for (const [start, end] of began < today ? [[began, today], [today, now]] : [[began, now]]) {
      if (end <= start) continue;
      const day = (days[dayKey(start)] ??= {}), slot = { working: 0, blocked: 0, longest: 0, ...day[a.space_name] };
      slot[a.status] += end - start;
      if (a.status === "blocked") { wait += end - start; slot.longest = Math.max(slot.longest, wait); }
      day[a.space_name] = slot;
    }
    if (a.status === "blocked") open[a.address] = wait;
  }
  return { at: now, days, open };
}

/** What the record holds for these spaces together, or null when nothing was measured. */
export function waitTotals(record, spaces) {
  const sum = { working: 0, blocked: 0, longest: 0 };
  for (const day of Object.values(record?.days ?? {})) for (const name of spaces ?? []) {
    const slot = day[name];
    if (!slot) continue;
    sum.working += slot.working; sum.blocked += slot.blocked; sum.longest = Math.max(sum.longest, slot.longest);
  }
  return sum.working + sum.blocked > 0 ? sum : null;
}
