import { readFileSync } from "node:fs";
// Test double for "gpui-kit" / "gpui-base": every builder call is recorded on a plain node, so a test can
// find elements by id and call the handlers floor.js attached (on_mouse_down, on_window_mouse_up, ...).
const placed = new WeakSet(); // gpui takes an element once and refuses it a second time
const place = (el) => {
  if (typeof el !== "string" && (typeof el !== "object" || el === null || Array.isArray(el))) throw new Error(`child(value) expects an element or a string, got ${Array.isArray(el) ? "an array" : String(el)}`);
  if (el && typeof el === "object") { if (placed.has(el)) throw new Error("element was already added to a parent"); placed.add(el); }
  return el;
};
// Herdr refuses a method it does not know; so does this double, by the names in its type file.
const known = new Set([...readFileSync(new URL("../gpui-kit.d.ts", import.meta.url), "utf8").matchAll(/^\s+(\w+)(?:<[^(]*>)?\(/gm)].map((m) => m[1]));
const make = (tag) => {
  const node = { tag, props: {}, handlers: {}, kids: [] };
  const proxy = new Proxy(node, {
    get(t, key) {
      if (key in t) return t[key];
      if (key === "then" || typeof key !== "string") return undefined;
      if (!known.has(key)) throw new Error(`unknown element method \`${key}\``);
      return (...args) => {
        if (key === "child") t.kids.push(place(args[0]));
        else if (key === "children") t.kids.push(...(args[0] ?? []).map(place));
        else if (key === "when") { if (args[0]) return args[1](proxy); }
        else if (key.startsWith("on_")) (t.handlers[key] ??= []).push(args.at(-1));
        else t.props[key] = args.length > 1 ? args : args[0];
        return proxy;
      };
    },
  });
  return proxy;
};
export const div = () => make("div"), h_flex = () => make("h_flex"), v_flex = () => make("v_flex"), svg = () => make("svg"), image = () => make("image");
export class View {}
export const PathBuilder = { fill: () => ({ move_to() { return this; }, line_to() { return this; }, close() { return this; }, build() { return this; } }), stroke: () => ({ move_to() { return this; }, line_to() { return this; }, close() { return this; }, dash_array() { return this; }, build() { return this; } }) };
export const Background = { solid: (color) => ({ color, opacity: (o) => ({ color, o }) }), pattern_slash: (color) => ({ color }) };
/** Scroll position double: a test sets `globalThis.__scrollY` to scroll every handle. */
export const ScrollHandle = { new: () => ({ offset: () => ({ x: 0, y: globalThis.__scrollY ?? 0 }), scroll_to_item() {}, release() { return true; } }) };
export class InputState { static new() { return { on() {}, value: () => "", set_value() {}, focus() {} }; } }
export const Input = { new: () => make("input") };
/** Depth-first walk over a recorded tree. */
export function* walk(n) { if (!n || typeof n !== "object" || !n.kids) return; yield n; for (const k of n.kids) yield* walk(k); }
