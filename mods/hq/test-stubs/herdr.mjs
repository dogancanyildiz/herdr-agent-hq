// Test double for Herdr's "herdr" module: state lives on globalThis.__herdr so a test can set it up.
const H = (globalThis.__herdr ??= { shared: {}, spaces: [], agents: [], terminals: [], settings: { zoom: 1 }, calls: [] });
const log = (name) => (...a) => { H.calls.push([name, ...a]); return null; };
export const shared = (k) => H.shared[k];
export const setShared = (k, v) => { H.calls.push(["setShared", k, v]); H.shared[k] = v; return null; };
export const spaces = () => H.spaces, agents = () => H.agents, terminals = () => H.terminals, panes = () => [];
export const settings = () => H.settings, props = () => H.props ?? null, checking = () => false, window = () => ({ visible: true });
export const appHome = () => null, readTextFile = null, home = () => "/tmp", layout = () => null, focused = () => null;
export const run = log("run"), notify = log("notify"), exec = async () => ({ stdout: "{}" }), hc = async () => ({ stdout: "" });
export const openOverlay = log("openOverlay"), closeOverlay = log("closeOverlay"), setAgentOrder = log("setAgentOrder");
export const knownAgents = async () => [], pickFolder = async () => null, updates = () => null, setBadge = log("setBadge");
export const keys = () => [], nextCommand = () => new Promise(() => {});
