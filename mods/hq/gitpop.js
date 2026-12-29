// Popups under the nav bar's git chips: the branch switcher (role "branches") and the sync menu
// (role "sync"). Each one-shot git command runs from a click, on the shown space's machine, in the
// repo the nav read (props from nav.js `popupProps`). Push, pull, stash and stash-and-switch ask
// first; fetch and switching to a local branch do not. After any command hq.gitReq is stamped so
// the nav reads git and GitHub again. Demo mode and `herdr-app check` draw fixtures and run nothing.

import { div } from "gpui-kit";
import { h_flex, v_flex, InputState, Input } from "gpui-base";
import { props, checking, shared, setShared, exec, spaces, panes, agents, run, openOverlay, closeOverlay, settings, knownAgents } from "herdr";
import { withAccounts } from "./accounts.js";
import { P } from "./kit.js";
import { FIXTURES } from "./fixtures.js";
import { BRANCH_FORMAT, parseBranches, parseStatus, worktreeBranches, blockedByChanges, okBranchName, agentIn, spaceFor, age } from "./git.js";
import { t, lang, upper } from "./i18n/index.js";

export const demo = () => checking() || shared("hq.demo") === true;
// Popup props: nav's, or in demo mode the fixture repo (check passes only { role }).
export const popProps = (p) => (demo() ? { ...FIXTURES["hq.demoGit"], machine: null, space: null, ...p } : (p ?? {}));
export const changed = () => setShared("hq.gitReq", { at: Date.now() });
export const errText = (r, fallback) => (String(r?.stderr ?? "").trim() || String(r?.stdout ?? "").trim() || fallback).slice(-600);
// A command that could not start reads like one that failed, with the reason as its stderr.
export const runIn = (command, p, args, timeout) =>
  (command === "git" ? exec("git", ["-C", p.root, ...args], { on: p.machine ?? null, timeout }) : exec(command, args, { cwd: p.root, on: p.machine ?? null, timeout }))
    .catch((e) => ({ code: -1, stdout: "", stderr: String(e?.message ?? e) }));
const git = (p, args, timeout = 120000) => runIn("git", p, args, timeout);

export const ageText = (at) => { if (!at) return ""; const a = age(at); return t(`git.age.${a.unit}`, { n: a.n }); };

// --- small shared pieces (prpop.js uses them too) ---

export function btn(id, label, onClick, { primary = false, warn = false, disabled = false, tip = null } = {}) {
  const lit = primary && !disabled;
  return div().id(id).px(9).py(3).flex_none().border(1).border_color(lit ? P.accent : warn ? P.red : P.line2).bg(lit ? P.accent : P.chrome)
    .text_size(11).text_color(disabled ? P.dim : lit ? P.bg : warn ? P.red : P.fg).when(lit, (el) => el.font_semibold())
    .when(Boolean(tip), (el) => el.tooltip(tip))
    .when(!disabled, (el) => el.cursor_pointer().hover((s) => s.border_color(P.accent)).on_click((_e, cx) => onClick(cx)))
    .child(label);
}
// Overlays do not get the layout's ui_font (Geist for HQ): set it, as the rest of HQ looks.
export const frame = (title, right, ...children) =>
  v_flex().size_full().font_family(String(settings()?.ui_font || "Geist")).bg(P.raised).border(1).border_color(P.line2).text_size(12).text_color(P.fg).overflow_hidden()
    .child(h_flex().flex_none().px(10).py(8).gap(8).items_center().border_b(1).border_color(P.line).text_size(10).text_color(P.dim)
      .child(div().flex_1().min_w(0).truncate().child(upper(title))).when(right != null, (el) => el.child(right)))
    .children(children.filter(Boolean));
export const cap = (text) => div().flex_none().px(10).pt(8).pb(2).text_size(10).text_color(P.dim).child(upper(text));
export const note = (text, color = P.yellow) => div().flex_none().mx(10).my(6).px(8).py(6).border_l(2).border_color(color).bg(P.bg).text_color(color).child(text);
export const footer = (...buttons) => h_flex().flex_none().flex_wrap().gap(6).px(10).py(8).border_t(1).border_color(P.line).children(buttons.filter(Boolean));
export const confirmBox = (id, text, onYes, onNo, extra = null, yes = null) =>
  v_flex().flex_none().mx(10).my(6).p(8).gap(6).border(1).border_color(P.accent).bg(P.bg)
    .child(div().child(text)).when(extra != null, (el) => el.child(extra))
    .child(h_flex().gap(6).when(Boolean(onYes), (el) => el.child(btn(`${id}-yes`, yes ?? t("gitpop.yes"), onYes, { primary: true })))
      .child(btn(`${id}-no`, t("gitpop.cancel"), onNo)));
export function agentBadge(a) {
  if (!a) return null;
  const color = a.status === "blocked" ? P.red : P.teal;
  return h_flex().flex_none().gap(4).items_center().text_size(10).text_color(color).child(div().size(6).bg(color))
    .child(`${a.app ?? "agent"} · ${a.space_name ?? ""}${a.status === "blocked" ? ` · ${t("status.blocked")}` : ""}`);
}

const LOCAL_MAX = 12, REMOTE_MAX = 6; // shortcut: rows past these are reached by typing; add a scroll box if that is not enough

export function openBranches(p) {
  openOverlay({ mod: "hq", kind: "popup", width: 440, height: 500, props: { ...p, role: "branches" } });
}
export function openSync(p) {
  openOverlay({ mod: "hq", kind: "popup", width: 320, height: 250, props: { ...p, role: "sync" } });
}

export class Branches {
  init(p, cx) {
    this.p = popProps(props() ?? p);
    this.query = "";
    this.list = null;  // { local, remote } once read
    this.trees = {};   // branch -> worktree path
    this.err = null;
    this.ask = null;   // { kind: "track", b } | { kind: "stash", name }
    this.stashFor = null; // the branch a refused switch can stash for
    this.picking = null;  // "Start with agent": { list: agents | null, err } while the agent list is open
    this.busy = false;
    this.input = InputState.new({ placeholder: t("gitpop.search") });
    this.input.on("change", (_e, cx) => { this.query = this.input.value(); cx.notify(); });
    this.input.on("submit", (_e, cx) => this.enter(cx));
    this.nameInput = InputState.new({ placeholder: t("gitpop.localName") });
    this.nameInput.on("submit", (_e, cx) => this.confirm(cx));
    cx.timer.after(60, () => this.input.focus());
    this.load(cx);
  }

  load(cx) {
    if (demo()) return this.apply(FIXTURES["hq.demoBranches"], FIXTURES["hq.demoWorktrees"]);
    if (!this.p.root) return this.apply("", "");
    cx.spawn(async (cx) => {
      const refs = await git(this.p, ["for-each-ref", `--format=${BRANCH_FORMAT}`, "refs/heads", "refs/remotes"], 15000);
      const trees = await git(this.p, ["worktree", "list", "--porcelain"], 15000);
      if (refs.code !== 0) this.err = errText(refs);
      this.apply(refs.code === 0 ? refs.stdout : "", trees.code === 0 ? trees.stdout : "");
      cx.notify();
    });
  }

  apply(refs, trees) { this.list = parseBranches(refs); this.trees = worktreeBranches(trees); }

  // Setting the filter directly is what the search field's change event does (tests use it too).
  setQuery(q, cx) { this.query = q; cx.notify(); }

  close() { if (this.p.overlay) closeOverlay(this.p.overlay); }

  shown() {
    const q = this.query.trim().toLowerCase(), hit = (b) => !q || b.name.toLowerCase().includes(q);
    return { local: (this.list?.local ?? []).filter(hit), remote: (this.list?.remote ?? []).filter(hit) };
  }
  // The row Enter and the buttons act on: the first match that is not the current branch.
  target() { const s = this.shown(); return s.local.find((b) => !b.current) ?? s.remote[0] ?? null; }
  // A new name the query offers: typed, valid, and no branch has it.
  newName() {
    const q = this.query.trim();
    return okBranchName(q) && !(this.list?.local ?? []).some((b) => b.name === q) ? q : null;
  }
  // The other worktree a branch is checked out in, or null.
  elsewhere(name) { const path = this.trees[name]; return path && path !== this.p.root ? path : null; }

  // Runs git steps in order; the first failure stops and shows git's text. Success closes the popup
  // unless `stay` (fetch: read the list again instead).
  act(cx, steps, onFail = null, stay = false) {
    if (this.busy || demo()) return;
    this.busy = true; this.err = null; this.ask = null; this.stashFor = null; this.stashed = null;
    cx.notify();
    cx.spawn(async (cx) => {
      for (const [i, args] of steps.entries()) {
        const r = await git(this.p, args);
        if (r.code !== 0) {
          this.err = errText(r, t("gitpop.gitFailed")); this.busy = false;
          onFail?.(r, i); changed(); cx.notify();
          return;
        }
      }
      this.busy = false; changed();
      if (stay) this.load(cx); else this.close();
      cx.notify();
    });
  }

  switchTo(name, cx) {
    this.act(cx, [["switch", name]], (r) => { if (blockedByChanges(r, this.p.changes ?? 0)) this.stashFor = name; });
  }

  // A row click: switch, or for a remote-only branch ask the local name, or go to the worktree that has it.
  pick(b, cx) {
    if (this.busy || demo() || !b) return;
    if (b.remote) {
      this.ask = { kind: "track", b };
      this.nameInput.set_value(b.branch);
      cx.timer.after(40, () => this.nameInput.focus());
      return cx.notify();
    }
    if (b.current) return;
    const path = this.elsewhere(b.name);
    if (path) {
      const s = spaceFor(path, spaces(), panes(), this.p.machine ?? null);
      if (s) run("space.select", { id: s.id });
      else run("space.new", { folder: path, machine: this.p.machine ?? "" });
      return this.close();
    }
    this.switchTo(b.name, cx);
  }

  enter(cx) {
    const s = this.shown();
    if (s.local.length || s.remote.length) this.pick(this.target(), cx);
  }

  create(name, cx) { if (okBranchName(name)) this.act(cx, [["switch", "-c", name]]); }

  confirm(cx) {
    const a = this.ask;
    if (!a || this.busy) return;
    if (a.kind === "track") {
      const name = this.nameInput.value().trim();
      if (okBranchName(name)) this.act(cx, [["switch", "-c", name, "--track", a.b.name]]);
    } else if (a.kind === "stash") {
      // The stash went in but the switch failed: say where the changes are.
      this.act(cx, [["stash", "push", "--include-untracked", "-m", `hq: before switching to ${a.name}`], ["switch", a.name]],
        (_r, step) => { if (step === 1) this.stashed = a.name; });
    }
  }

  openWorktree() {
    if (demo()) return;
    const b = this.target(), branch = b && !b.remote ? b.name : this.newName();
    openOverlay({ mod: "worktree", kind: "dialog", width: 440, height: 260, props: { space: this.p.space ?? undefined, folder: this.p.root, action: "new", ...(branch ? { branch } : {}) } });
    this.close();
  }

  // Where "Start with agent" starts: the target branch's other worktree (a tab there), else a worktree for the
  // target or the typed new name (Herdr's worktree dialog, which also starts the agent). Never the current
  // branch, never a remote-only one (its worktree would not track the remote).
  agentPlace() {
    const b = this.target();
    if (b?.remote) return null;
    if (b) { const path = this.elsewhere(b.name); return path ? { kind: "tab", path, branch: b.name } : { kind: "worktree", branch: b.name }; }
    const fresh = this.newName();
    return fresh ? { kind: "worktree", branch: fresh } : null;
  }

  pickAgent(cx) {
    if (this.busy || !this.agentPlace()) return;
    this.picking = { list: null, err: null };
    cx.notify();
    if (demo()) { this.picking.list = FIXTURES["hq.demoKnownAgents"]; return cx.notify(); }
    cx.spawn(async (cx) => {
      // The agents installed on the repo's machine: that is where the new terminal runs.
      try { const all = await knownAgents({ on: this.p.machine ?? null }); if (this.picking) this.picking.list = withAccounts(all.filter((a) => a.installed), this.p.machine == null ? shared("hq.quota") : null); }
      catch (e) { if (this.picking) { this.picking.err = String(e?.message ?? e); this.picking.list = []; } }
      cx.notify();
    });
  }

  startAgent(agent) {
    const place = this.agentPlace();
    this.picking = null;
    if (demo() || !place || !agent?.run?.length) return;
    if (place.kind === "tab") {
      const s = spaceFor(place.path, spaces(), panes(), this.p.machine ?? null);
      if (s) run("tab.new", { space: s.id, argv: agent.run, focus: true });
      else run("space.new", { folder: place.path, machine: this.p.machine ?? "", argv: agent.run });
    } else {
      openOverlay({ mod: "worktree", kind: "dialog", width: 440, height: 260,
        props: { space: this.p.space ?? undefined, folder: this.p.root, action: "new", branch: place.branch, argv: agent.run } });
    }
    this.close();
  }

  row(b, id, on) {
    const path = b.remote ? null : this.elsewhere(b.name) ?? (b.current ? this.p.root : null);
    const agent = path && !demo() ? agentIn(panes(), agents(), { path, branch: b.name, machine: this.p.machine ?? null })
      : demo() && path ? FIXTURES["hq.demoOrg"].agents[b.current ? 1 : 2] : null;
    return h_flex().id(id).flex_none().px(10).py(4).gap(8).items_center().text_color(on ? P.fg : P.mut).when(on, (el) => el.bg(P.line))
      .cursor_pointer().hover((s) => s.bg(P.line).text_color(P.fg)).on_click((_e, cx) => this.pick(b, cx))
      .child(div().w(10).flex_none().text_color(P.accent).child(b.current ? "✓" : ""))
      .child(div().flex_1().min_w(0).truncate().child(b.name))
      .when(!b.current && Boolean(this.elsewhere(b.name)), (el) => el.child(div().flex_none().px(5).border(1).border_color(P.line2).text_size(10).text_color(P.mut).child(t("gitpop.worktreeTag"))))
      .when(Boolean(agent), (el) => el.child(agentBadge(agent)))
      .when(Boolean(b.gone), (el) => el.child(div().flex_none().text_size(10).text_color(P.red).child(t("gitpop.gone"))))
      .when(b.ahead > 0, (el) => el.child(div().flex_none().text_color(P.blue).child(`↑${b.ahead}`)))
      .when(b.behind > 0, (el) => el.child(div().flex_none().text_color(P.yellow).child(`↓${b.behind}`)))
      .child(div().flex_none().text_size(10).text_color(P.dim).child(ageText(b.at)));
  }

  render() {
    const s = this.shown(), target = this.target(), fresh = this.newName();
    const local = s.local.slice(0, LOCAL_MAX), remote = s.remote.slice(0, REMOTE_MAX);
    const more = s.local.length - local.length + s.remote.length - remote.length;
    const a = this.ask;
    const asking = a?.kind === "track"
      ? confirmBox("gb-track", t("gitpop.trackAsk", { name: a.b.name }), (cx) => this.confirm(cx), (cx) => { this.ask = null; cx.notify(); },
        div().h(26).px(6).border(1).border_color(P.line2).child(Input.new(this.nameInput).h_full().text_size(12).text_color(P.fg)), t("gitpop.trackYes"))
      : a?.kind === "stash"
        ? confirmBox("gb-stash", t("gitpop.stashAsk", { name: a.name }), (cx) => this.confirm(cx), (cx) => { this.ask = null; cx.notify(); })
        : null;
    return frame(t("gitpop.branches", { repo: this.p.repo ?? "" }),
      btn("gb-fetch", t("gitpop.fetchShort"), (cx) => this.act(cx, [["fetch", "--prune"]], null, true), { disabled: this.busy || demo() }),
      div().flex_none().mx(10).mt(8).mb(4).h(26).px(6).border(1).border_color(P.accent).bg(P.bg)
        .child(Input.new(this.input).h_full().text_size(12).text_color(P.fg)),
      this.p.changes > 0 ? note(t("gitpop.dirty", { n: this.p.changes })) : null,
      this.err ? note(this.err, P.red) : null,
      this.stashed ? note(t("gitpop.stashedNote", { name: this.stashed })) : null,
      this.stashFor && !a ? h_flex().flex_none().px(10).py(4).child(btn("gb-stash-offer", t("gitpop.stashSwitch"), (cx) => { this.ask = { kind: "stash", name: this.stashFor }; cx.notify(); }, { warn: true })) : null,
      asking,
      this.picking ? v_flex().flex_none().mx(10).my(6).p(8).gap(6).border(1).border_color(P.accent).bg(P.bg)
        .child(div().child(t("gitpop.agentAsk", { name: this.agentPlace()?.branch ?? "" })))
        .when(Boolean(this.picking.err), (el) => el.child(div().text_color(P.red).child(this.picking.err)))
        .when(this.picking.list === null, (el) => el.child(div().text_color(P.dim).child(t("gitpop.loading"))))
        .when(this.picking.list?.length === 0 && !this.picking.err, (el) => el.child(div().text_color(P.dim).child(t("gitpop.noAgents"))))
        .child(h_flex().flex_wrap().gap(6).children((this.picking.list ?? []).map((a) => btn(`gb-agent-${a.key}`, a.name ?? a.key, () => this.startAgent(a))))
          .child(btn("gb-agent-no", t("gitpop.cancel"), (cx) => { this.picking = null; cx.notify(); })))
        : null,
      this.busy ? div().flex_none().px(10).py(4).text_color(P.dim).child(t("gitpop.working")) : null,
      this.list === null ? div().px(10).py(6).text_color(P.dim).child(t("gitpop.loading")) : null,
      local.length ? cap(t("gitpop.local")) : null,
      ...local.map((b, i) => this.row(b, `gb-l-${i}`, b === target)),
      remote.length ? cap(t("gitpop.remoteOnly")) : null,
      ...remote.map((b, i) => this.row(b, `gb-r-${i}`, b === target)),
      more > 0 ? div().flex_none().px(10).py(4).text_size(10).text_color(P.dim).child(t("gitpop.more", { n: more })) : null,
      fresh && !s.local.length && !s.remote.length
        ? h_flex().id("gb-create-offer").flex_none().px(10).py(4).gap(8).text_color(P.green).cursor_pointer().hover((st) => st.bg(P.line))
          .on_click((_e, cx) => this.create(fresh, cx)).child(t("gitpop.createHere", { name: fresh }))
        : null,
      div().flex_1(),
      footer(
        btn("gb-switch", t("gitpop.switch"), (cx) => this.pick(target, cx), { primary: true, disabled: !target || this.busy }),
        btn("gb-new", t("gitpop.newHere"), (cx) => this.create(fresh, cx), { disabled: !fresh || this.busy, tip: fresh ? null : t("gitpop.newTip") }),
        btn("gb-worktree", t("gitpop.openWorktree"), () => this.openWorktree(), { disabled: this.busy || !this.p.space || (!fresh && (!target || target.remote)) }),
        btn("gb-agent", t("gitpop.startAgent"), (cx) => this.pickAgent(cx), { disabled: this.busy || Boolean(this.picking) || !this.agentPlace(), tip: t("gitpop.startAgentTip") }),
      ));
  }
}

// --- sync ---

// The first row is the one ↑/↓ asks for: pull when behind, else push when ahead, else fetch.
export function syncOrder({ upstream, ahead = 0, behind = 0, publish = false }) {
  if (publish || !upstream) return ["publish", "fetch", "stash"];
  return behind > 0 ? ["pull", "push", "fetch", "stash"] : ahead > 0 ? ["push", "pull", "fetch", "stash"] : ["fetch", "pull", "push", "stash"];
}
export const SYNC_ARGS = {
  push: () => ["push"], pull: () => ["pull", "--rebase"], fetch: () => ["fetch", "--prune"],
  stash: () => ["stash", "push", "--include-untracked", "-m", "hq: stash"], publish: (branch) => ["push", "-u", "origin", branch],
};
const ASKS = new Set(["push", "pull", "stash", "publish"]);
// These act on whatever is checked out: the branch is read again right before, and must be the one the confirm named.
const ON_BRANCH = new Set(["push", "pull", "publish"]);

export class Sync {
  init(p, cx) {
    this.p = popProps(props() ?? p);
    this.ask = null; this.err = null; this.done = null; this.busy = false;
    this.fetchedAt = null; // epoch ms of .git/FETCH_HEAD, once read
    if (!demo() && this.p.root) cx?.spawn(async (cx) => { await this.readFetchTime(); cx.notify(); });
  }

  close() { if (this.p.overlay) closeOverlay(this.p.overlay); }

  // FETCH_HEAD's mtime on the repo's machine (GNU stat, then BSD stat); null when never fetched.
  async readFetchTime() {
    // Relative to the repo root unless git gives it absolute (worktrees); --path-format needs git 2.31.
    const path = await git(this.p, ["rev-parse", "--git-path", "FETCH_HEAD"], 10000);
    const rel = path.code === 0 ? path.stdout.trim() : "";
    if (!rel) return;
    const file = rel.startsWith("/") ? rel : `${this.p.root}/${rel}`;
    let st = await runIn("stat", this.p, ["-c", "%Y", file], 10000);
    if (st.code !== 0) st = await runIn("stat", this.p, ["-f", "%m", file], 10000);
    const sec = Number(st.stdout.trim());
    this.fetchedAt = st.code === 0 && sec > 0 ? sec * 1000 : null;
  }

  // A row click: fetch runs; the others only ask. Only the confirm's yes button runs them.
  press(kind, cx) {
    if (this.busy || demo()) return;
    if (ASKS.has(kind)) { this.ask = kind; this.err = null; return cx.notify(); }
    this.go(kind, cx);
  }

  go(kind, cx) {
    if (this.busy || demo()) return;
    this.ask = null; this.busy = true; this.err = null; this.done = null;
    cx.notify();
    cx.spawn(async (cx) => {
      const now = ON_BRANCH.has(kind) ? await git(this.p, ["branch", "--show-current"], 15000) : null;
      const r = now && (now.code !== 0 || now.stdout.trim() !== this.p.branch)
        ? { code: 1, stderr: t("gitpop.branchMoved", { was: this.p.branch ?? "", now: now.stdout.trim() || "—" }) }
        : await git(this.p, SYNC_ARGS[kind](this.p.branch));
      if (r.code !== 0) this.err = errText(r, t("gitpop.gitFailed"));
      else this.done = kind;
      if (kind === "fetch") await this.readFetchTime();
      // Fresh counts for the rows, and the bar reads again.
      const st = await git(this.p, ["status", "--porcelain=v2", "--branch"], 15000);
      if (st.code === 0) {
        const s = parseStatus(st.stdout);
        Object.assign(this.p, { upstream: s.upstream, ahead: s.ahead, behind: s.behind, changes: s.changes });
        if (s.upstream) this.p.publish = false;
      }
      this.busy = false; changed(); cx.notify();
    });
  }

  rowText(kind) {
    const p = this.p;
    if (kind === "push") return [`↑`, t("gitpop.push", { n: p.ahead }), p.ahead ? "" : t("gitpop.nothingOut")];
    if (kind === "pull") return [`↓`, t("gitpop.pull"), p.behind ? t("gitpop.incoming", { n: p.behind }) : t("gitpop.nothingIn")];
    if (kind === "fetch") return [`↻`, t("gitpop.fetch"), ""];
    if (kind === "stash") return [`≡`, t("gitpop.stash", { n: p.changes }), ""];
    return [`↑`, t("gitpop.publish", { branch: p.branch ?? "" }), ""];
  }

  askText(kind) {
    const p = this.p;
    return kind === "push" ? t("gitpop.pushAsk", { n: p.ahead, upstream: p.upstream ?? "" })
      : kind === "pull" ? t("gitpop.pullAsk", { upstream: p.upstream ?? "" })
        : kind === "stash" ? t("gitpop.stashAllAsk", { n: p.changes })
          : t("gitpop.publishAsk", { branch: p.branch ?? "" });
  }

  render() {
    const p = this.p, order = syncOrder(p);
    const off = (kind) => this.busy || (kind === "push" && !p.ahead) || (kind === "stash" && !p.changes) || (kind === "publish" && !p.branch);
    const rows = order.map((kind, i) => {
      const [icon, label, hint] = this.rowText(kind), dis = off(kind);
      return h_flex().id(`gs-${kind}`).flex_none().px(10).py(5).gap(8).items_center().text_color(dis ? P.dim : i === 0 ? P.fg : P.mut)
        .when(i === 0 && !dis, (el) => el.bg(P.line))
        .when(!dis, (el) => el.cursor_pointer().hover((s) => s.bg(P.line).text_color(P.fg)).on_click((_e, cx) => this.press(kind, cx)))
        .child(div().w(12).flex_none().text_color(i === 0 && !dis ? P.blue : P.dim).child(icon))
        .child(div().flex_1().min_w(0).truncate().child(label))
        .when(Boolean(hint) || i === 0, (el) => el.child(div().flex_none().text_size(10).text_color(P.dim).child(hint || t("gitpop.suggested"))));
    });
    const remote = p.upstream ? p.upstream.split("/")[0] : "origin";
    const fetched = demo() ? Date.now() - 60e3 : this.fetchedAt;
    return frame(`${p.branch ?? "—"} ↔ ${remote}`,
      div().flex_none().child(fetched ? t("gitpop.fetchedAgo", { ago: ageText(fetched) }) : t("gitpop.neverFetched")),
      ...rows,
      this.ask ? confirmBox(`gs-${this.ask}`, this.askText(this.ask), (cx) => this.go(this.ask, cx), (cx) => { this.ask = null; cx.notify(); }) : null,
      this.busy ? div().flex_none().px(10).py(4).text_color(P.dim).child(t("gitpop.working")) : null,
      this.done ? note(t(`gitpop.done.${this.done}`), P.green) : null,
      this.err ? note(this.err, P.red) : null);
  }
}
