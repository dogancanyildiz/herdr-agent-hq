// Test double for Herdr's "herdr" module: state lives on globalThis.__herdr so a test can set it up.
import fs from "node:fs";
const file = JSON.parse(fs.readFileSync(new URL("../../../themes/agent-hq-night.json", import.meta.url), "utf8"));
const NIGHT = { ...file.colors, background: file.background, foreground: file.foreground, ...Object.fromEntries(file.ansi.map((c, i) => [`ansi${i}`, c])) };
const H = (globalThis.__herdr ??= { shared: {}, spaces: [], agents: [], terminals: [], settings: { zoom: 1 }, calls: [] });
const log = (name) => (...a) => { H.calls.push([name, ...a]); return null; };
export const shared = (k) => H.shared[k];
export const setShared = (k, v) => { H.calls.push(["setShared", k, v]); H.shared[k] = v; return null; };
export const spaces = () => H.spaces, machines = () => H.machines ?? [], agents = () => H.agents, terminals = () => H.terminals, panes = () => H.panes ?? [];
export const settings = () => H.settings, props = () => H.props ?? null, checking = () => H.checking === true, window = () => H.window ?? { visible: true };
export const appHome = () => H.appHome ?? null, readTextFile = async (...a) => { H.calls.push(["readTextFile", ...a]); return H.readTextFile ? await H.readTextFile(...a) : null; }, home = () => "/tmp", layout = () => H.layout ?? null, focused = () => null;
export const run = log("run"), notify = log("notify"), exec = async (...a) => { H.calls.push(["exec", ...a]); return H.exec?.(...a) ?? { code: 0, stdout: "{}" }; };
export const hc = async (...a) => { H.calls.push(["hc", ...a]); return (await H.hc?.(...a)) ?? { code: 0, stdout: "" }; };
export const openOverlay = log("openOverlay"), closeOverlay = log("closeOverlay"), setAgentOrder = log("setAgentOrder");
export const knownAgents = async (...a) => { H.calls.push(["knownAgents", ...a]); return H.knownAgents ?? []; }, pickFolder = async (...a) => { H.calls.push(["pickFolder", ...a]); return H.picked ?? null; }, updates = () => null, setBadge = log("setBadge");
export const theme = () => { H.themeReads = (H.themeReads ?? 0) + 1; return H.theme ?? NIGHT; };
export const themes = () => H.themes ?? [], writeTextFile = async (...a) => { H.calls.push(["writeTextFile", ...a]); return H.writeTextFile?.(...a) ?? null; };
export const keys = () => [], nextCommand = () => new Promise(() => {});
