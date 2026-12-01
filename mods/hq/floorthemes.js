// Department decor themes (pure data, no herdr import). Contributors: add a theme here and draw any new item
// kind in decor.js. Keywords are lower-case ASCII (Turkish letters folded); short ones (≤ 3) match whole words,
// longer ones also match as a word prefix ("design" ↔ "designers").

/** Item kind → [width, height] in logical px; decor.js draws each one inside exactly this box. */
export const ITEM_SIZE = {
  coffee: [34, 62], couch: [96, 38], mugtable: [60, 34], whiteboard: [92, 64], plant: [26, 44],
  monitorwall: [120, 64], nocsign: [56, 22], cabletray: [120, 12],
  vault: [64, 72], shield: [34, 40], cctv: [30, 80], codewall: [96, 64], stripe: [140, 12],
  easel: [44, 70], palette: [34, 24], moodboard: [80, 58],
  bell: [30, 34], target: [52, 52], headset: [50, 40], tickets: [80, 58],
  bookshelf: [60, 74], plantwall: [70, 70], chartwall: [96, 64], printer: [46, 38],
  cooler: [22, 54], coffeetable: [60, 26],
};

export const THEMES = [
  { id: "development", keywords: ["development", "dev", "gelistirme", "yazilim", "engineering"], items: ["coffee", "mugtable", "plant"] }, // cafeteria bits; the whiteboard is the meeting strip
  { id: "ops", keywords: ["ops", "operations", "operasyon", "devops", "infra", "sre"], items: ["nocsign", "monitorwall", "cabletray"] },
  { id: "security", keywords: ["security", "cyber", "guvenlik", "siber", "sec", "infosec"], items: ["vault", "codewall", "cctv", "shield", "stripe"] },
  { id: "design", keywords: ["design", "tasarim", "ux", "ui", "art", "sanat"], items: ["easel", "palette", "moodboard"] },
  { id: "sales", keywords: ["sales", "satis", "pazarlama", "marketing"], items: ["bell", "target"] },
  { id: "support", keywords: ["support", "destek", "helpdesk", "musteri", "customer"], items: ["headset", "tickets"] },
  { id: "hr", keywords: ["hr", "ik", "human", "insan", "people", "personel"], items: ["bookshelf", "plantwall"] },
  { id: "data", keywords: ["data", "veri", "analytics", "analitik", "bi"], items: ["chartwall", "plant"] },
];
export const OFFICE = { id: "office", keywords: [], items: ["bookshelf", "plant", "printer"] };
export const LOUNGE = { id: "lounge", keywords: [], items: ["couch", "coffeetable", "coffee", "cooler"] };

const fold = (s) => String(s ?? "").toLowerCase()
  .replace(/[ıİ]/g, "i").replace(/i̇/g, "i").replace(/ğ/g, "g").replace(/ü/g, "u")
  .replace(/ş/g, "s").replace(/ö/g, "o").replace(/ç/g, "c");

/** The decor theme for a department (by id and name); unknown names get the generic office. */
export function themeOf(dept) {
  const words = fold(`${dept?.id ?? ""} ${dept?.name ?? ""}`).split(/[^a-z0-9]+/).filter(Boolean);
  const hit = (k) => words.some((w) => w === k || (k.length > 3 && w.startsWith(k)));
  return THEMES.find((t) => t.keywords.some(hit)) ?? OFFICE;
}
