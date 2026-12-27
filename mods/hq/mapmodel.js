// What the map says about each agent and about each pair that wrote to each other. Pure.
//   node: { key, address, name, space, spaceId, tab, state, since, ctx, what, helpers: [{ name, done, at }], repo, big }
//   state: "you" (waits for the person) | "stuck" | "peer" (asked another agent, no answer yet) | "working" | "done" | "idle"
//   link: { a, b, from, to, n, at, text, open, addresses }   a, b, from, to: keys; the pair's last message; open: it asks and nobody answered
export const HOUR = 3600e3;
export const STUCK = 10 * 60e3; // a working agent whose log stood still this long may hang; a long command looks the same
const REST = 30 * 60e3; // a finished agent keeps its card this long
export const STATES = ["you", "stuck", "peer", "working", "done", "idle"];
const resting = (s) => s === "idle" || s === "done";

// Programs put a spinner before the title, or only their own name.
export const titleText = (a) => {
  const text = String(a.title ?? "").replace(/^[^\p{L}\p{N}]+/u, "").trim();
  return !text || [a.program?.name, a.app, a.space_name, "Claude Code", "claude"].some((x) => x && x.toLowerCase() === text.toLowerCase()) ? null : text;
};

/**
 * `questions`: Map address -> what a finished or blocked agent asks (null: blocked, not read yet).
 * `talk`: helpers/talk.py's reply or null. `places`: the saved places, by key.
 */
export function mapModel({ agents = [], terminals = [], questions = new Map(), talk = null, repos = [], places = {}, now }) {
  const term = new Map(terminals.map((t) => [t.address, t])), parent = (address) => term.get(address)?.parent;
  const top = agents.filter((a) => !parent(a.address)), mates = new Map();
  for (const a of top) mates.set(a.space, (mates.get(a.space) ?? 0) + 1);
  const keyBy = new Map(top.map((a) => [a.address, `${a.space}/${a.tab ?? a.address}`]));
  // Two agents split in one tab would share a key.
  const count = new Map(); for (const k of keyBy.values()) count.set(k, (count.get(k) ?? 0) + 1);
  for (const [address, k] of keyBy) if (count.get(k) > 1) keyBy.set(address, `${k}/${address}`);
  // A helper terminal's message belongs to the agent that started it.
  const owner = (address) => { let at = address; for (let i = 0; i < 8 && parent(at); i += 1) at = parent(at); return keyBy.get(at); };

  const said = (talk?.messages ?? []).filter((m) => now - m.at < HOUR).map((m) => ({ ...m }));
  // hq-send's label is the only sign of a message to a program whose log is not read.
  for (const t of terminals) {
    const from = t.labels?.["hq.msg.from"], at = Number(t.labels?.["hq.msg.at"]);
    if (from && at <= now && now - at < HOUR && !said.some((m) => m.from === from && m.to === t.address && Math.abs(m.at - at) < 120e3)) said.push({ from, to: t.address, at, text: null, asks: false });
  }
  const messages = said.map((m) => ({ ...m, from: owner(m.from), to: owner(m.to) })).filter((m) => m.from && m.to && m.from !== m.to).sort((a, b) => a.at - b.at);
  const pairs = new Map();
  for (const m of messages) {
    const [a, b] = [m.from, m.to].sort(), id = `${a}|${b}`;
    pairs.set(id, { a, b, from: m.from, to: m.to, n: (pairs.get(id)?.n ?? 0) + 1, at: m.at, text: m.text, open: m.asks });
  }
  const links = [...pairs.values()], asked = new Set(links.filter((l) => l.open).map((l) => l.from)), linked = new Set(links.flatMap((l) => [l.a, l.b]));
  const repoBy = new Map(repos.map((r) => [r.name, r]));

  const nodes = top.map((a) => {
    const key = keyBy.get(a.address), log = talk?.agents?.[a.address], labels = term.get(a.address)?.labels ?? {};
    const ctx = Number(labels["agent.context"] ?? labels["claude.context"] ?? labels["codex.context"] ?? labels["agy.context"] ?? NaN);
    const since = a.since ?? (a.status_wait_ms != null ? now - a.status_wait_ms : null), own = (log?.helpers ?? []);
    const waits = a.status === "blocked" || (resting(a.status) && questions.get(a.address));
    const hangs = a.status === "working" && log && now - log.last > STUCK && (since == null || now - since > STUCK);
    const state = waits ? "you" : hangs ? "stuck" : resting(a.status) && asked.has(key) ? "peer" : a.status === "working" ? "working" : a.status === "done" ? "done" : "idle";
    const shared = mates.get(a.space) > 1, part = a.pane_name || a.tab_name;
    const running = terminals.filter((t) => t.parent === a.address && t.state !== "exited" && t.state !== "ended").map((t) => ({ name: t.labels?.["org.role"] ?? t.name ?? t.address, done: false, at: now }));
    return {
      key, address: a.address, space: a.space_name, spaceId: a.space, tab: a.tab ?? null, name: shared && part ? `${a.space_name} · ${part}` : a.space_name,
      state, since: state === "stuck" ? log.last : since, ctx: Number.isFinite(ctx) ? Math.max(0, Math.min(100, ctx)) : null,
      what: (waits && questions.get(a.address)) || titleText(a), helpers: [...running, ...own].sort((x, y) => Number(x.done) - Number(y.done)),
      repo: repoBy.get(a.space_name) ?? null, big: (places[key]?.w ?? 1) > 1 || (places[key]?.h ?? 1) > 1,
    };
  });
  // Resting: nothing to say, nobody wrote, nothing runs for it, and not stretched by hand.
  const rests = (n) => n.state === "idle" && !n.big && !linked.has(n.key) && !n.helpers.some((h) => !h.done) && (n.since == null || now - n.since > REST);
  const log = [
    ...messages.map((m) => ({ type: "message", at: m.at, from: m.from, to: m.to, text: m.text })),
    ...nodes.flatMap((n) => n.helpers.filter((h) => h.done).map((h) => ({ type: "helper", at: h.at, key: n.key, text: h.name }))),
    ...nodes.filter((n) => n.since != null && ["you", "done", "idle"].includes(n.state)).map((n) => ({ type: n.state === "you" ? "asked" : "finished", at: n.since, key: n.key, text: null })),
  ].filter((e) => now - e.at < HOUR && now >= e.at).sort((a, b) => b.at - a.at).slice(0, 40);
  return { nodes: nodes.filter((n) => !rests(n)), rest: nodes.filter(rests), links, messages, log };
}

/** The keys kept lit while one is picked: itself and everybody it wrote with. */
export const around = (links, key) => new Set([key, ...links.filter((l) => l.a === key || l.b === key).flatMap((l) => [l.a, l.b])]);
