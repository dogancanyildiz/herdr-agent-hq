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
 * The local space already on `folder` (as picked: trailing slashes ignored, compared both as picked and
 * with symlinks resolved). Spaces on another machine never match: the folder picker is local.
 */
export function spaceForFolder(spaces, picked, resolved = null) {
  const trim = (p) => String(p ?? "").replace(/\/+$/, "") || "/";
  const want = new Set([trim(picked), ...(resolved ? [trim(resolved)] : [])]);
  return (spaces ?? []).find((s) => !s.machine && s.folder && want.has(trim(s.folder))) ?? null;
}
