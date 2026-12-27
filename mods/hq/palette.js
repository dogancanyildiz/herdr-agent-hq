// The colours every view draws with, read from Herdr's live theme so light and dark both work.
// hq-tabs and hq-toast carry a smaller copy: a mod cannot count on another mod's folder.
import { theme } from "herdr";
import { readable } from "./colors.js";

const SLOT = {
  bg: "canvas", chrome: "chrome", panel: "surface", raised: "raised", line: "border", line2: "input",
  fg: "foreground", mut: "muted", dim: "dim", accent: "accent",
  blue: "working", green: "done", yellow: "blocked", red: "ansi9",
  peach: "ansi3", mauve: "ansi13", teal: "ansi14", pink: "ansi5",
};

// theme() builds a fresh object each time and one draw asks for hundreds of colours, so the
// answer is kept until the current draw ends.
let now = null;
const colors = () => {
  if (!now) { now = theme(); Promise.resolve().then(() => { now = null; }); }
  return now;
};
const lazy = (target, key, get) => Object.defineProperty(target, key, { enumerable: true, get });

export const P = Object.keys(SLOT).reduce((p, key) => lazy(p, key, () => colors()[SLOT[key]]), {});

// A module-level table of colours: values are P keys, read when used and never frozen at load.
export const live = (slots) => Object.keys(slots).reduce((out, key) => lazy(out, key, () => P[slots[key]]), Array.isArray(slots) ? [] : {});

// org.js and orgstore.js hand out these stock hexes (saved in hq.org); a person's own colour is kept but made readable.
const STOCK = { "#59c2ff": "blue", "#ff8f40": "peach", "#95e6cb": "teal", "#d2a6ff": "mauve", "#f29668": "pink", "#ffb454": "yellow", "#aad94c": "green" };
export const ink = (color) => {
  const slot = STOCK[String(color ?? "").toLowerCase()];
  return slot ? P[slot] : [P.bg, P.chrome, P.panel, P.raised].reduce((c, bg) => readable(c, bg), color);
};

export const tint = (color, alpha) => color.slice(0, 7) + alpha;
