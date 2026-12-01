// What the sidebar saves about the organisation, kept in shared("hq.org"):
//   { departments: [{ id, name, color }], assign: { [spaceId]: departmentId }, order: [deptId…],
//     projectOrder: { [deptId]: [spaceId…] } }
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
  ...(store?.projectOrder && typeof store.projectOrder === "object" && !Array.isArray(store.projectOrder)
    ? { projectOrder: Object.fromEntries(Object.entries(store.projectOrder).filter(([, v]) => Array.isArray(v))
        .map(([k, v]) => [k, v.filter((id) => typeof id === "string" && id)])) } : {}),
});

/** `projects` (zones with `.space`) of one department in the saved order; unsaved ones follow in their given order. */
export function projectsInOrder(store, deptId, projects) {
  const saved = clean(store).projectOrder?.[deptId] ?? [];
  const rank = (p) => { const i = saved.indexOf(p?.space); return i < 0 ? saved.length : i; };
  return projects.map((p, i) => [p, i]).sort((a, b) => rank(a[0]) - rank(b[0]) || a[1] - b[1]).map(([p]) => p);
}

// Moves project `fromId` right before (or after) `toId` inside `deptId`'s list. Views pass the space ids as
// shown (`shown`), so projects never saved before keep their place; ids not in the list change nothing.
// Saved ids that are not shown right now (a closed space, an offline machine) keep their slots.
export function reorderProjects(store, deptId, fromId, toId, place = "before", shown = null) {
  const s = clean(store), saved = s.projectOrder?.[deptId] ?? [];
  const list = (shown ?? saved).filter((id) => typeof id === "string" && id);
  if (!fromId || fromId === toId || !list.includes(toId)) return s;
  const rest = list.filter((id) => id !== fromId);
  rest.splice(rest.indexOf(toId) + (place === "after" ? 1 : 0), 0, fromId);
  // Walk the saved list: a shown id's slot takes the next id of the new shown order, a hidden id stays put.
  const queue = [...rest], inShown = new Set(rest), merged = [];
  for (const id of saved) merged.push(inShown.has(id) ? queue.shift() : id);
  merged.push(...queue);
  return { ...s, projectOrder: { ...s.projectOrder, [deptId]: merged } };
}

export function departmentOrder(store, model) {
  const ids = model.departments.map((d) => d.id), saved = clean(store).order ?? [];
  return [...saved.filter((id) => ids.includes(id)), ...ids.filter((id) => !saved.includes(id))];
}

// Moves `fromId` right before `toId` (or right after it with `after`). `store.order` may already hold ids
// the store does not know (label-made departments); they are kept.
export function reorderDepartments(store, fromId, toId, after = false) {
  const s = clean(store), saved = s.order ?? [];
  const ids = [...saved, ...["development", "ops", ...s.departments.map((d) => d.id)].filter((id) => !saved.includes(id))];
  if (fromId === toId) return s;
  if (!ids.includes(fromId) || !ids.includes(toId)) return s;
  const rest = ids.filter((id) => id !== fromId);
  rest.splice(rest.indexOf(toId) + (after ? 1 : 0), 0, fromId);
  return { ...s, order: rest };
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
    ...(s.projectOrder ? { projectOrder: Object.fromEntries(Object.entries(s.projectOrder).filter(([dept]) => dept !== id)) } : {}),
  };
}

// Moves a space; moving it to the department the rules already give it just forgets the override.
export function moveSpace(store, spaceId, deptId, natural) {
  const s = clean(store);
  if (!spaceId) return s;
  const assign = { ...s.assign };
  if (!deptId || deptId === natural) delete assign[spaceId]; else assign[spaceId] = deptId;
  if (!s.projectOrder) return { ...s, assign };
  // It leaves the other saved lists and goes last in its new department's list (when that one is saved).
  const dept = deptId || natural, projectOrder = {};
  for (const [k, ids] of Object.entries(s.projectOrder)) projectOrder[k] = k === dept ? ids : ids.filter((id) => id !== spaceId);
  if (dept && projectOrder[dept] && !projectOrder[dept].includes(spaceId)) projectOrder[dept] = [...projectOrder[dept], spaceId];
  return { ...s, assign, projectOrder };
}

