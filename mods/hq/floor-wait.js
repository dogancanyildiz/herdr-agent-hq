export const floorWaitMs = (changedAt, now, firstSeen) => Math.max(0, now - (changedAt ?? firstSeen));
