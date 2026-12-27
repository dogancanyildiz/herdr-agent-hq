// Contrast maths (WCAG), free of Herdr so it can be tested alone.
const rgb = (hex) => {
  const m = /^#([0-9a-f]{3}|[0-9a-f]{6}|[0-9a-f]{8})$/i.exec(String(hex ?? ""));
  if (!m) return null;
  const h = m[1].length === 3 ? [...m[1]].map((c) => c + c).join("") : m[1];
  return [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16));
};
const hexOf = (c) => `#${c.map((v) => Math.round(v).toString(16).padStart(2, "0")).join("")}`;
const lum = (c) => c.map((v) => v / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4))
  .reduce((sum, v, i) => sum + v * [0.2126, 0.7152, 0.0722][i], 0);

export function contrast(a, b) {
  const [hi, lo] = [lum(rgb(a) ?? [0, 0, 0]), lum(rgb(b) ?? [0, 0, 0])].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

// The colour itself when it reads on `bg`, else the nearest step towards black or white that does.
export function readable(color, bg, min = 4.5) {
  const end = contrast("#ffffff", bg) > contrast("#000000", bg) ? 255 : 0;
  const from = rgb(color) ?? [end, end, end];
  if (rgb(color) && contrast(color, bg) >= min) return color;
  for (let k = 0.05; k < 1; k += 0.05) {
    const hex = hexOf(from.map((v) => v + (end - v) * k));
    if (contrast(hex, bg) >= min) return hex;
  }
  return hexOf([end, end, end]);
}
