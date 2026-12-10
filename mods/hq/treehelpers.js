export function departmentZones(zones, deptId) {
  return zones.filter((z) => z.kind !== "shared" && z.dept === deptId
    && (z.kind === "project" || z.space || z.seats.some((s) => s.agent && !s.stand)))
    .sort((a, b) => (a.kind === "dept" ? -1 : 0) - (b.kind === "dept" ? -1 : 0));
}

export const visibleAgentSeats = (seats) => seats.filter((s) => s.agent && !s.stand);

export function addedDepartment(previous, next) {
  const oldIds = new Set((previous?.departments ?? []).map((d) => d.id));
  return (next?.departments ?? []).find((d) => !oldIds.has(d.id)) ?? null;
}

/**
 * A finished header drag in the sidebar: `{ from, to, after }` to reorder, or null when nothing should be
 * written (demo, a click under the 4 px threshold, released off every header, on itself).
 */
export function reorderDecision(drag, demo) {
  if (demo || !drag?.moved || !drag.to || drag.to === drag.from) return null;
  return { from: drag.from, to: drag.to, after: Boolean(drag.after) };
}

/**
 * A finished project-row drag in the sidebar: `{ kind: "reorder", dept, from, to, place }` inside its own
 * department, `{ kind: "move", space, dept, to?, place? }` onto another one, or null (demo, a click, no
 * target, itself). `to`/`place` are set when the pointer is on a project row, so the project lands before
 * or after that row; a header has neither and is appended. `drag` is
 * { space, dept, moved, to: { dept, space?, after? } | null }.
 */
export function projectDropDecision(drag, demo) {
  const to = drag?.to;
  if (demo || !drag?.moved || !drag.space || !to?.dept) return null;
  if (to.dept !== drag.dept) {
    const move = { kind: "move", space: drag.space, dept: to.dept };
    if (to.space && to.space !== drag.space) {
      move.to = to.space;
      move.place = to.after ? "after" : "before";
    }
    return move;
  }
  if (!to.space || to.space === drag.space) return null;
  return { kind: "reorder", dept: drag.dept, from: drag.space, to: to.space, place: to.after ? "after" : "before" };
}

/**
 * The local space already on `folder` (as picked: trailing slashes ignored, compared both as picked and
 * with symlinks resolved). Spaces on another machine never match: the folder picker is local.
 */
export function spaceForFolder(spaces, picked, resolved = null) {
  const trim = (p) => String(p ?? "").replace(/\/+$/, "") || "/";
  const want = new Set([trim(picked), ...(resolved ? [trim(resolved)] : [])]);
  return (spaces ?? []).find((s) => !s.machine && s.folder && want.has(trim(s.folder))) ?? null;
}

/** The machines a project can open on besides this computer: named, and their layout answers. */
export const remoteMachines = (machines) => (machines ?? []).filter((m) => m.name && m.layout === "ready").map((m) => m.name);

/** The choice after `current`: this computer (null), then each remote machine, then round again. */
export function nextMachine(names, current) {
  const all = [null, ...names];
  return all[(all.indexOf(current ?? null) + 1) % all.length];
}

/**
 * What a typed project means on another machine, where no folder picker reaches: a path ("/…", "~/…")
 * opens that folder and is named after it; anything else is a name and starts in that machine's home.
 */
export function remoteProject(text) {
  const v = String(text ?? "").trim();
  if (!/^(\/|~(\/|$))/.test(v)) return { name: v, folder: null };
  const folder = v.replace(/\/+$/, "") || "/";
  return { name: folder.split("/").pop() || folder, folder };
}
