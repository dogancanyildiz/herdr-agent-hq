// Colours from Herdr's live theme, under the names mods/hq uses (mods/hq/palette.js).
import { theme } from "herdr";

const SLOT = { bg: "canvas", chrome: "chrome", panel: "surface", raised: "raised", line: "border", line2: "input", fg: "foreground", mut: "muted",
  dim: "dim", accent: "accent", blue: "working", green: "done", yellow: "blocked", red: "ansi9" };
export const P = Object.keys(SLOT).reduce((p, key) => Object.defineProperty(p, key, { get: () => theme()[SLOT[key]] }), {});
