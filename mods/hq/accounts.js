// The agents to choose from, each followed by its other accounts on this computer (`accounts` of hq.quota).
export const withAccounts = (list, quota) => list.flatMap((a) => [a, ...(quota?.accounts ?? [])
  .filter((x) => x.base === a.key || x.base === String(a.run?.[0] ?? "").split("/").pop())
  .map((x) => ({ ...a, key: `${a.key}-${x.alias}`, name: `${a.name ?? a.key} · ${x.alias}`, run: x.run }))]);
