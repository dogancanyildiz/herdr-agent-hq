// What the canvas draws: frames (org.js zones) holding one card per terminal that has a tab. Pure.
//   card: { address, role: id | null, name, app, status: null for a plain terminal, since, ctx, agent, space, tab }

// A project's frame is named by its space, which survives a rename; org.js zones are keyed by name.
const frameId = (z) => (z.kind === "project" && z.space ? `space:${z.space}` : z.id);

export function canvasModel(org, { spaces = [], panes = [], agents = [], terminals = [] }) {
  const spaceBy = new Map(spaces.map((s) => [s.id, s]));
  const tabBy = new Map(spaces.flatMap((s) => (s.tabs ?? []).map((t) => [t.id, { space: s.id, name: t.name }])));
  const agentBy = new Map(agents.map((a) => [a.address, a]));
  const parentOf = new Map(terminals.filter((t) => t.parent).map((t) => [t.address, t.parent]));

  // Where org.js seated each agent. `stand` is the copy a finished agent gets in the lounge: not a place of its own.
  const seatBy = new Map(), zoneOfSpace = new Map();
  for (const z of org.zones) for (const s of z.seats) if (s.agent && !s.stand) seatBy.set(s.agent.address, { zone: z.id, seat: s });
  // An agent labelled into another project says nothing about where its space's plain terminals belong.
  const labelled = new Set(terminals.filter((t) => t.labels?.["org.project"]).map((t) => t.address));
  const bySeat = (guest) => { for (const [address, { zone }] of seatBy) { const id = agentBy.get(address)?.space; if (id && labelled.has(address) === guest && !zoneOfSpace.has(id)) zoneOfSpace.set(id, zone); } };
  bySeat(false);
  for (const z of org.zones) if (z.space && !zoneOfSpace.has(z.space)) zoneOfSpace.set(z.space, z.id);
  bySeat(true);

  const cards = new Map(org.zones.map((z) => [z.id, []])), seen = new Set();
  const add = (address, spaceId, tab, tabName, program, status) => {
    if (seen.has(address)) return;
    seen.add(address);
    const a = agentBy.get(address), seat = seatBy.get(address);
    const zone = seat?.zone ?? seatBy.get(parentOf.get(address))?.zone ?? zoneOfSpace.get(spaceId);
    if (!cards.has(zone)) return; // its space is not known yet: the next draw has it
    const role = seat && seat.seat.role !== "agent" ? seat.seat.role : null;
    cards.get(zone).push({
      address, role, name: String(tabName || program?.name || address), app: program?.name ?? null, status: a?.status ?? status ?? null,
      since: a?.since ?? null, ctx: seat?.seat.agent.ctx ?? null, agent: Boolean(a), space: spaceId, tab: tab ?? null,
    });
  };
  for (const a of agents) add(a.address, a.space, a.tab, a.tab_name, a.program, a.status);
  for (const p of panes) { const tab = tabBy.get(p.tab); if (p.terminal && tab) add(p.terminal, tab.space, p.tab, p.name || tab.name, p.program, p.status); }

  const frames = org.zones.map((z) => {
    const space = spaceBy.get(z.space);
    return { id: frameId(z), name: z.name, kind: z.kind, dept: z.dept, color: z.color, space: z.space, canHire: Boolean(space) && !space.machine, cards: cards.get(z.id) };
  }).filter((f) => f.cards.length || (f.kind === "project" && f.canHire));
  // Every frame that could be shown: an empty one is hidden, not gone, and keeps its place.
  const known = [...org.zones.map(frameId), ...(org.departments ?? []).map((d) => `dept:${d.id}`), ...spaces.map((s) => `space:${s.id}`)];
  return { frames, known, links: org.links.filter((l) => seen.has(l.from) && seen.has(l.to)) };
}
