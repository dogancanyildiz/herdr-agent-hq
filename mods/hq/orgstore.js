// What the sidebar saves about the organisation, kept in shared("hq.org"):
//   { departments: [{ id, name, color }], assign: { [spaceId]: departmentId } }
// These are pure: each returns the next store. The caller does the setShared.

const COLORS = ["#d2a6ff", "#f29668", "#aad94c", "#ffb454", "#95e6cb"];
const BUILTIN = new Set(["development", "ops", "shared"]);

const norm = (value) => String(value ?? "").trim().toLowerCase()
  .replace(/İ/g, "i").replace(/i\u0307/g, "i").replace(/ı/g, "i")
  .replace(/[ğĞ]/g, "g").replace(/[üÜ]/g, "u").replace(/[şŞ]/g, "s")
  .replace(/[öÖ]/g, "o").replace(/[çÇ]/g, "c");

export const emptyStore = () => ({ departments: [], assign: {}, order: [] });

const clean = (store) => ({
  departments: Array.isArray(store?.departments) ? store.departments.filter((d) => d && typeof d === "object" && d.id) : [],
  assign: store?.assign && typeof store.assign === "object" && !Array.isArray(store.assign)
    ? Object.fromEntries(Object.entries(store.assign).filter(([, v]) => typeof v === "string" && v)) : {},
  ...(Array.isArray(store?.order) ? { order: store.order.filter((id) => typeof id === "string") } : {}),
});

export function departmentOrder(store, model) {
  const ids = model.departments.map((d) => d.id), saved = clean(store).order ?? [];
  return [...saved.filter((id) => ids.includes(id)), ...ids.filter((id) => !saved.includes(id))];
}

// `store.order` may already hold ids the store does not know (label-made departments); they are kept.
export function reorderDepartments(store, fromId, toId) {
  const s = clean(store), saved = s.order ?? [];
  const ids = [...saved, ...["development", "ops", ...s.departments.map((d) => d.id)].filter((id) => !saved.includes(id))];
  if (fromId === toId) return s;
  const from = ids.indexOf(fromId), to = ids.indexOf(toId);
  if (from < 0 || to < 0) return s;
  ids.splice(to, 0, ...ids.splice(from, 1));
  return { ...s, order: ids };
}

// "Müşteri İşleri" -> "musteri-isleri"; never a built-in id, never one already taken.
export function slug(name, taken = []) {
  const map = { ı: "i", İ: "i", ğ: "g", Ğ: "g", ü: "u", Ü: "u", ş: "s", Ş: "s", ö: "o", Ö: "o", ç: "c", Ç: "c" };
  const base = [...String(name ?? "")].map((c) => map[c] ?? c).join("").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "") || "bolum";
  const used = new Set([...BUILTIN, ...taken]);
  let id = base, n = 2;
  while (used.has(id)) id = `${base}-${n++}`;
  return id;
}

// Compared ignoring case, Turkish letters and punctuation: "Dev!" and "ortak-alan" are taken too,
// since the id they would get is one org.js treats as built in.
const flat = (value) => norm(value).replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
const RESERVED = new Set(["development", "dev", "ops", "shared", "lounge", "ortak-alan"]);

// Adds a department; a blank name, a built-in one or one already there changes nothing.
export function addDepartment(store, name) {
  const s = clean(store), label = String(name ?? "").trim().slice(0, 24);
  if (!label) return s;
  const key = flat(label);
  if (RESERVED.has(key) || (key && s.departments.some((d) => flat(d.name) === key))) return s;
  const id = slug(label, s.departments.map((d) => d.id));
  return { ...s, departments: [...s.departments, { id, name: label, color: COLORS[s.departments.length % COLORS.length] }] };
}

// Removes a department; the projects that were moved into it go back to where the rules put them.
export function removeDepartment(store, id) {
  const s = clean(store);
  return {
    departments: s.departments.filter((d) => d.id !== id),
    assign: Object.fromEntries(Object.entries(s.assign).filter(([, dept]) => dept !== id)),
    ...(s.order ? { order: s.order.filter((dept) => dept !== id) } : {}),
  };
}

// Moves a space; moving it to the department the rules already give it just forgets the override.
export function moveSpace(store, spaceId, deptId, natural) {
  const s = clean(store);
  if (!spaceId) return s;
  const assign = { ...s.assign };
  if (!deptId || deptId === natural) delete assign[spaceId]; else assign[spaceId] = deptId;
  return { ...s, assign };
}

/**
 * Agents in `spaceId` whose `org.dept` / `org.project` labels override where their space is filed. A space
 * moved on the floor only moves them once these labels are cleared.
 */
export function labelledAgents(spaceId, agents, terminals) {
  const labels = new Map((terminals ?? []).map((t) => [t.address, t.labels ?? {}]));
  return (agents ?? []).filter((a) => a.space === spaceId)
    .map((a) => a.address).filter((addr) => labels.get(addr)?.["org.dept"] || labels.get(addr)?.["org.project"]);
}
