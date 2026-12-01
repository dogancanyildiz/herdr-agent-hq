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
