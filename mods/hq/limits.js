// Limits over time, pure: what each window's pace leads to, its history, early resets and banked resets.
//   log (shared "hq.quotaLog"): { at, samples: { [key]: { used, resets_at, points: [[ms, used]] } }, events: [...], held: { [provider]: reset_credits } }
//   event: { at, provider, type: "reset" | "used" | "expired", limits?: [{id, scope, from, to}], kind?, count?, by: "me" | "all" | null }
//   credit (shared "hq.resetCredits"): { id, provider, kind: "session" | "weekly" | "model" | "full", count, expires, warned? }

const HOUR = 3600e3, DAY = 24 * HOUR;
const DROP = 5;          // a fall this deep is a reset, not a correction
const SLACK = 10 * 60e3; // how far before the due time still counts as the ordinary reset
const PAIR = 2 * HOUR; // "I used it" and the fall it caused are at most this far apart
const EVENTS_FOR = 60 * DAY, WARN = 3 * DAY;
const ORDER = ["claude", "codex", "agy", "copilot"];

const isObj = (v) => Boolean(v) && typeof v === "object" && !Array.isArray(v);
// Antigravity's two weekly windows trade the id "weekly_model" as their use changes; the scope tells them apart.
export const limitKey = (provider, l) => [provider, l.id === "weekly_model" ? "weekly" : l.id, l.scope ?? ""].join(":");

// ms of [a, b] outside the quiet hours. quiet: { from, to } local hours, may pass midnight; null: none.
export function activeMs(a, b, quiet) {
  if (!(b > a)) return 0;
  if (!quiet || quiet.from === quiet.to) return b - a;
  let off = 0;
  const day = new Date(a); day.setHours(0, 0, 0, 0); day.setDate(day.getDate() - 1);
  for (; day.getTime() < b; day.setDate(day.getDate() + 1)) {
    const s = new Date(day), e = new Date(day);
    s.setHours(quiet.from); e.setHours(quiet.to);
    if (quiet.to < quiet.from) e.setDate(e.getDate() + 1);
    off += Math.max(0, Math.min(b, e.getTime()) - Math.max(a, s.getTime()));
  }
  return Math.max(0, b - a - off);
}

// The moment by which `share` (0..1) of the window's active time has passed.
function whenActive(start, end, share, quiet) {
  let lo = start, hi = end;
  const goal = activeMs(start, end, quiet) * share;
  for (let i = 0; i < 40; i += 1) { const mid = (lo + hi) / 2; if (activeMs(start, mid, quiet) < goal) lo = mid; else hi = mid; }
  return hi;
}

/**
 * Every limit of every reachable provider, in a fixed order. `elapsed` is calendar time (where the chart's "now"
 * stands); `due` is where usage should be by now and `forecast` the pace at the reset, both without quiet hours.
 * `outAt`: when it runs out at this pace, or null.
 */
export function limitRows(quota, { now, quiet = null, log = null } = {}) {
  const rank = (p) => { const i = ORDER.indexOf(p.id.split(":")[0]); return i < 0 ? ORDER.length : i; };
  const providers = [...(quota?.providers ?? [])].filter((p) => p?.ok).sort((a, b) => rank(a) - rank(b));
  return providers.flatMap((p) => (p.limits ?? []).filter((l) => l?.used != null).map((l) => {
    const key = limitKey(p.id, l), used = l.used, span = l.duration_ms;
    const row = { key, provider: p.id, name: p.name, id: l.id, scope: l.scope ?? null, days: span ? span / DAY : null, used, resets_at: l.resets_at ?? null, start: null, elapsed: null, due: null, forecast: null, outAt: null, points: [] };
    if (!(span > 0) || l.resets_at == null) return row;
    const end = l.resets_at, start = end - span, at = Math.min(Math.max(now, start), end), q = span > DAY ? quiet : null;
    row.start = start;
    row.elapsed = (100 * (at - start)) / span;
    row.due = (100 * activeMs(start, at, q)) / (activeMs(start, end, q) || 1);
    if (row.due >= 10) row.forecast = Math.min(999, Math.round((100 * used) / row.due)); // earlier than that a pace is noise
    if (used >= 100) row.outAt = at;
    else if (row.forecast > 100) row.outAt = whenActive(start, end, 100 / ((100 * used) / row.due), q);
    row.points = (log?.samples?.[key]?.points ?? []).filter(([t]) => t >= start && t <= at).map(([t, u]) => [(100 * (t - start)) / span, u]);
    return row;
  }));
}

export const verdict = (row) => (row.used >= 100 ? "out" : row.used === 0 && row.start == null ? "unused" : row.forecast == null ? "new" : row.forecast > 100 ? "over" : row.forecast >= 90 ? "edge" : "fine");
// The limit to talk about first: the fastest one that is not used up already.
export const riskiest = (rows) => rows.filter((r) => r.used < 100 && r.forecast != null).sort((a, b) => b.forecast - a.forecast)[0] ?? null;

export function parseLog(raw) {
  const l = isObj(raw) ? raw : {};
  return { at: Number(l.at) || 0, samples: isObj(l.samples) ? l.samples : {}, events: Array.isArray(l.events) ? l.events : [], held: !isObj(l.held) ? null : "available" in l.held ? { codex: l.held } : l.held };
}
export const parseCredits = (raw) => (Array.isArray(raw) ? raw : []).filter((c) => isObj(c) && c.id && c.provider && c.count > 0 && Number.isFinite(c.expires));

const unclaimed = (events, provider, now) => events.find((e) => e.type === "reset" && e.provider === provider && e.by == null && now - e.at < PAIR);
const spend = (credits, c) => credits.flatMap((x) => (x !== c ? [x] : c.count > 1 ? [{ ...c, count: c.count - 1 }] : []));

/**
 * One more quota reading. A window's points are kept only where the percentage changed. Usage that falls well
 * before its reset is due was reset early. The same log back when the reading is not new.
 */
export function logQuota(log, quota) {
  const at = quota?.at;
  // A record far ahead of the clock was written while the clock was wrong: it must not block new readings.
  if (!at || quota.error || (at <= log.at && log.at - at < DAY)) return log;
  const samples = { ...log.samples }, events = [];
  let held = log.held, past = log.events;
  for (const p of quota.providers ?? []) {
    if (!p?.ok || p.stale) continue;
    const early = [];
    for (const l of p.limits ?? []) {
      if (l?.used == null) continue;
      const key = limitKey(p.id, l), was = samples[key];
      if (l.resets_at == null && !(was?.used - l.used >= DROP)) continue; // an untouched window has no reset time
      const start = l.resets_at == null ? at : l.resets_at - (l.duration_ms ?? 0);
      const fell = was ? was.used - l.used : 0, over = was && was.resets_at - at <= SLACK;
      if (fell >= DROP && !over) early.push({ id: l.id, scope: l.scope ?? null, from: was.used, to: l.used });
      const kept = !was || fell >= DROP ? [] : was.points.filter(([t]) => t >= start);
      samples[key] = { used: l.used, resets_at: l.resets_at ?? null, points: kept.length && kept.at(-1)[1] === l.used ? kept : [...kept, [at, l.used]] };
    }
    let by = null;
    if (p.reset_credits) {
      const had = held?.[p.id], gone = had ? had.available - p.reset_credits.available : 0;
      if (gone > 0) {
        const expired = Math.min(gone, (had.expires_at ?? []).filter((e) => e <= at).length);
        if (expired) events.push({ at, provider: p.id, type: "expired", count: expired, by: null });
        if (gone > expired) {
          by = "me";
          const seen = early.length ? null : unclaimed(past, p.id, at); // the fall came one reading before the count
          if (seen) past = past.map((e) => (e === seen ? { ...e, by } : e));
          else if (!early.length) events.push({ at, provider: p.id, type: "used", count: gone - expired, by });
        }
      }
      held = { ...held, [p.id]: p.reset_credits };
    }
    if (early.length) events.push({ at, provider: p.id, type: "reset", limits: early, by });
  }
  // "I used it" was pressed before the fall was seen: one event, not two.
  const mine = (e) => events.find((n) => n.type === "reset" && n.provider === e.provider && e.type === "used" && at - e.at < PAIR);
  const before = past.filter((e) => { const n = mine(e); if (n) n.by = "me"; return !n; });
  return { at, samples, held, events: [...events, ...before].filter((e) => at - e.at < EVENTS_FOR).slice(0, 50) };
}

// One credit spent. A reset seen just before that nobody has claimed is that one.
export function useCredit(credits, log, id, now) {
  const c = credits.find((x) => x.id === id);
  if (!c) return { credits, log };
  const seen = unclaimed(log.events, c.provider, now);
  return {
    credits: spend(credits, c),
    log: { ...log, events: seen ? log.events.map((e) => (e === seen ? { ...e, by: "me" } : e)) : [{ at: now, provider: c.provider, type: "used", kind: c.kind, count: 1, by: "me" }, ...log.events] },
  };
}

// Whose doing an early reset was. "me" also spends the credit that runs out first, when one was entered, unless
// "I used it" already spent it in the day before (the window was hidden and the fall was seen late).
export function claimReset(credits, log, at, provider, by) {
  const it = log.events.find((e) => e.at === at && e.provider === provider && e.type === "reset" && e.by == null);
  if (!it) return { credits, log };
  const paid = by === "me" ? log.events.find((e) => e.type === "used" && e.provider === provider && e.at <= at && at - e.at < DAY) : null;
  const next = { ...log, events: log.events.filter((e) => e !== paid).map((e) => (e === it ? { ...e, by } : e)) };
  const c = by === "me" && !paid ? credits.filter((x) => x.provider === provider).sort((a, b) => a.expires - b.expires)[0] : null;
  return { log: next, credits: c ? spend(credits, c) : credits };
}

// Lapsed credits leave the list and enter the history; those close to it are returned once in `warn`.
export function sweepCredits(credits, log, now) {
  const dead = credits.filter((c) => c.expires <= now), warn = credits.filter((c) => c.expires > now && c.expires - now <= WARN && !c.warned);
  if (!dead.length && !warn.length) return { credits, log, warn };
  return {
    warn,
    credits: credits.filter((c) => c.expires > now).map((c) => (warn.includes(c) ? { ...c, warned: true } : c)),
    log: { ...log, events: [...dead.map((c) => ({ at: c.expires, provider: c.provider, type: "expired", kind: c.kind, count: c.count, by: null })), ...log.events].slice(0, 50) },
  };
}

// What can be spent now, soonest to lapse first: entered by hand, and what the provider itself reports.
export function creditRows(credits, quota) {
  const own = credits.map((c) => ({ ...c, auto: false }));
  const auto = (quota?.providers ?? []).filter((p) => p?.ok && p.reset_credits?.available > 0)
    .map((p) => ({ id: `auto:${p.id}`, provider: p.id, kind: "full", count: p.reset_credits.available, expires: p.reset_credits.expires_at?.[0] ?? null, auto: true }));
  return [...own, ...auto].sort((a, b) => (a.expires ?? Infinity) - (b.expires ?? Infinity));
}
