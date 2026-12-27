// Popup under the PR and CI chips (role "pr"): the current branch's pull request, its checks and
// recent runs, and one-shot gh actions on the shown space's machine. With no PR it offers
// `gh pr create --fill --draft`. Merge and create ask first, and so does "Send failure to agent",
// which pastes the failed job's log tail into the agent working on this branch (`hc send`). Demo mode and
// `herdr-app check` draw fixtures and run nothing.

import { div } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { props, exec, hc, panes, agents, window, openOverlay, closeOverlay } from "herdr";
import { P, live } from "./kit.js";
import { FIXTURES } from "./fixtures.js";
import { agentIn } from "./git.js";
import { ghInfo, parsePr, parseRuns, mergeReadiness, mergeMethods, failedRunId, logTail, failureMessage, duration } from "./gh.js";
import { demo, popProps, changed, errText, runIn, ageText, btn, frame, cap, note, footer, confirmBox, agentBadge } from "./gitpop.js";
import { t } from "./i18n/index.js";

const CHECK = { ok: "✓", fail: "✗", run: "●", skip: "–" }, TONE = live({ ok: "green", fail: "red", run: "yellow", skip: "dim" });

export function openPr(p) {
  openOverlay({ mod: "hq", kind: "popup", width: 470, height: p.pr ? 480 : 200, props: { ...p, role: "pr" } });
}

// The browser opens on this computer, whatever machine the repo is on. Only https: a check's url is set by
// whoever posts the check, and `open` would also launch file:// or app-scheme urls.
export function openUrl(url) {
  if (!/^https:\/\/[^\s]+$/.test(String(url ?? ""))) return false;
  const os = window()?.platform;
  // rundll32, not `cmd /c start`: cmd would read & in the url as a command separator.
  const [cmd, args] = os === "macos" ? ["open", [url]] : os === "windows" ? ["rundll32", ["url.dll,FileProtocolHandler", url]] : ["xdg-open", [url]];
  exec(cmd, args).catch(() => {});
  return true;
}

export class PrPop {
  init(p) {
    this.p = popProps(props() ?? p);
    if (demo()) { this.pr = parsePr(FIXTURES["hq.demoPr"]); this.runs = parseRuns(FIXTURES["hq.demoRuns"]); }
    else { this.pr = this.p.pr ?? null; this.runs = this.p.runs ?? []; }
    this.ask = null;     // "merge" | "create" | "rerun" | "ready" | "send"
    this.pin = null;     // the run and agent the "send" confirm names
    this.methods = null; // merge methods the repo allows, once read
    this.busy = false; this.err = null; this.done = null; this.url = null;
  }

  close() { if (this.p.overlay) closeOverlay(this.p.overlay); }

  agent() {
    if (demo()) return FIXTURES["hq.demoOrg"].agents[1];
    return this.p.root && this.p.branch ? agentIn(panes(), agents(), { path: this.p.root, branch: this.p.branch, machine: this.p.machine ?? null }) : null;
  }

  // One gh action, then a fresh read for this popup and a stamp for the bar.
  act(cx, work) {
    if (this.busy || demo()) return;
    this.busy = true; this.err = null; this.done = null;
    cx.notify();
    cx.spawn(async (cx) => {
      try {
        this.done = await work();
        const info = await ghInfo(exec, this.p.root, this.p.branch, this.p.machine ?? null).catch(() => null);
        if (info?.status === "ok") { this.pr = info.pr; this.runs = info.runs; }
      } catch (e) { this.err = String(e?.message ?? e); }
      this.busy = false; changed(); cx.notify();
    });
  }

  gh(args, timeout = 60000) {
    return runIn("gh", this.p, args, timeout).then((r) => { if (r.code !== 0) throw new Error(errText(r, t("pr.ghFailed"))); return r; });
  }

  // Every button but Open asks first: it sets `ask`; only the confirm's yes button runs.
  setAsk(kind, cx) { if (!this.busy && !demo()) { this.ask = kind; this.err = null; cx.notify(); } }

  toggleReady(cx) {
    const pr = this.pr;
    this.ask = null;
    this.act(cx, async () => { await this.gh(["pr", "ready", String(pr.number), ...(pr.state === "draft" ? [] : ["--undo"])]); return pr.state === "draft" ? "ready" : "draft"; });
  }

  rerun(cx, id) { this.ask = null; this.act(cx, async () => { await this.gh(["run", "rerun", String(id), "--failed"]); return "rerun"; }); }

  sendFailure(cx, id, agent) {
    this.act(cx, async () => {
      const log = await this.gh(["run", "view", String(id), "--log-failed"], 120000);
      const r = await hc(["send", agent.address, failureMessage(this.p.branch, id, logTail(log.stdout, 60))]);
      if (r?.code !== 0) throw new Error(errText(r, t("pr.hcFailed")));
      return "sent";
    });
  }

  // Demo shows the confirm step too; its Send is stopped by `act`.
  askSend(cx, pin) { if (!this.busy) { this.ask = "send"; this.pin = pin; this.err = null; cx.notify(); } }

  askMerge(cx) {
    if (this.busy || demo()) return;
    this.ask = "merge"; this.methods = null; this.err = null;
    cx.notify();
    cx.spawn(async (cx) => {
      const r = await runIn("gh", this.p, ["repo", "view", "--json", "mergeCommitAllowed,squashMergeAllowed,rebaseMergeAllowed"], 30000);
      try { this.methods = r.code === 0 ? mergeMethods(JSON.parse(r.stdout)) : []; } catch { this.methods = []; }
      if (r.code !== 0) this.err = errText(r, t("pr.ghFailed"));
      cx.notify();
    });
  }

  // Merges only the head the person saw in this popup: GitHub refuses with --match-head-commit if commits
  // landed since, so nothing they have not looked at gets merged.
  merge(cx, method) {
    const n = String(this.pr.number), oid = this.pr.headOid;
    this.ask = null;
    this.act(cx, async () => {
      if (!oid) throw new Error(t("pr.ghFailed"));
      await this.gh(["pr", "merge", n, `--${method}`, "--match-head-commit", oid], 120000);
      return "merged";
    });
  }

  create(cx) {
    this.ask = null;
    this.act(cx, async () => {
      const r = await this.gh(["pr", "create", "--fill", "--draft", "--head", this.p.branch], 120000);
      this.url = (r.stdout.match(/https?:\/\/\S+/g) ?? []).at(-1) ?? null;
      return "created";
    });
  }

  status() {
    return [
      this.busy ? div().flex_none().px(10).py(4).text_color(P.dim).child(t("gitpop.working")) : null,
      this.done ? note(t(`pr.done.${this.done}`, { url: this.url ?? "" }), P.green) : null,
      this.err ? note(this.err, P.red) : null,
    ];
  }

  renderCreate() {
    const asking = this.ask === "create";
    return frame(t("pr.none", { branch: this.p.branch ?? "" }), null,
      div().flex_none().px(10).py(8).text_color(P.mut).child(t("pr.noneBody")),
      asking ? confirmBox("pr-create", t("pr.createAsk"), (cx) => this.create(cx), (cx) => { this.ask = null; cx.notify(); }) : null,
      ...this.status(),
      this.url ? h_flex().id("pr-created-url").flex_none().px(10).py(4).text_color(P.blue).cursor_pointer().on_click(() => openUrl(this.url)).child(this.url) : null,
      div().flex_1(),
      footer(btn("pr-create", t("pr.create"), (cx) => { if (!this.busy && !demo()) { this.ask = "create"; cx.notify(); } }, { primary: true, disabled: this.busy || Boolean(this.url) })));
  }

  render() {
    const pr = this.pr;
    if (!pr) return this.renderCreate();
    const ready = mergeReadiness(pr), agent = this.agent(), failId = failedRunId(pr, this.runs);
    const why = t(`pr.why.${ready.key}`, { detail: ready.detail });
    const pin = failId && agent ? `${failId} ${agent.address}` : null;
    // A confirm that no longer names the current failure and agent is dropped, not silently retargeted.
    if (this.ask === "send" && pin !== this.pin) this.ask = null;
    const runName = this.runs.find((r) => r.id === failId)?.name ?? pr.checks.find((c) => c.url?.includes(`/runs/${failId}/`))?.name ?? failId;
    const kv = (k, v) => h_flex().flex_none().gap(10).px(10).py(2).child(div().w(90).flex_none().text_color(P.dim).child(k))
      .child(typeof v === "string" ? div().flex_1().min_w(0).truncate().child(v) : v);
    const review = pr.review ? t(`pr.review.${pr.review}`) : t("pr.review.none");
    const open = pr.state === "open" || pr.state === "draft";
    const no = (cx) => { this.ask = null; cx.notify(); };
    const mergeText = this.methods === null ? t("pr.mergeLoading") : this.methods.length ? t("pr.mergeAsk", { n: pr.number, base: pr.base }) : t("pr.mergeNone");
    const asking = this.ask === "merge"
      ? confirmBox("pr-merge", ready.ok ? mergeText : `${t("pr.mergeNotReady", { why })} ${mergeText}`, null, no,
        h_flex().gap(6).children((this.methods ?? []).map((m) => btn(`pr-merge-${m}`, t(`pr.method.${m}`), (cx) => this.merge(cx, m), { primary: true }))))
      : this.ask === "rerun" ? confirmBox("pr-rerun", t("pr.rerunAsk", { id: failId ?? "" }), (cx) => this.rerun(cx, failId), no)
        : this.ask === "ready" ? confirmBox("pr-ready", pr.state === "draft" ? t("pr.readyAsk") : t("pr.draftAsk"), (cx) => this.toggleReady(cx), no)
          : this.ask === "send" ? confirmBox("pr-send", t("pr.sendAsk", { run: runName, agent: `${agent.app ?? "agent"} · ${agent.space_name ?? ""}/${agent.tab_name ?? ""}` }),
            (cx) => { this.ask = null; cx.notify(); this.sendFailure(cx, failId, agent); }, no, null, t("pr.sendYes"))
            : null;
    return frame(`PR #${pr.number} · ${t(`pr.state.${pr.state}`)}`,
      btn("pr-open", t("pr.openWeb"), () => { if (!demo() && pr.url) openUrl(pr.url); }, { disabled: !pr.url }),
      div().flex_none().px(10).py(8).font_semibold().child(pr.title),
      kv(t("pr.branch"), `${pr.head} → ${pr.base}`),
      kv(t("pr.size"), h_flex().gap(6).child(div().text_color(P.green).child(`+${pr.additions}`)).child(div().text_color(P.red).child(`−${pr.deletions}`))
        .child(div().text_color(P.mut).child(t("pr.files", { n: pr.files })))),
      kv(t("pr.reviewLabel"), review),
      kv(t("pr.merge"), div().flex_1().min_w(0).truncate().text_color(ready.ok ? P.green : P.red).child(why)),
      kv(t("pr.agent"), agent ? agentBadge(agent) : div().text_color(P.dim).child(t("pr.noAgent"))),
      // The lists take what is left and clip, so a confirm box and the footer always stay in view.
      v_flex().flex_1().min_h(0).overflow_hidden().children([
      pr.checks.length ? cap(t("pr.checks")) : null,
      ...pr.checks.slice(0, 6).map((c, i) => {
        const d = duration(c.ms);
        return h_flex().flex_none().px(10).py(3).gap(8).items_center()
          .child(div().w(12).flex_none().text_color(TONE[c.state]).child(CHECK[c.state]))
          .child(div().flex_1().min_w(0).truncate().text_color(P.mut).child(c.workflow ? `${c.workflow} · ${c.name}` : c.name))
          .when(Boolean(d), (el) => el.child(div().flex_none().text_size(10).text_color(P.dim).child(t(`pr.dur.${d.unit}`, { n: d.n }))))
          .when(Boolean(c.url), (el) => el.child(btn(`pr-log-${i}`, t("pr.log"), () => { if (!demo()) openUrl(c.url); })));
      }),
      this.runs.length ? cap(t("pr.runs")) : null,
      ...this.runs.map((r) => h_flex().flex_none().px(10).py(3).gap(8).items_center()
        .child(div().w(12).flex_none().text_color(TONE[r.state]).child("●"))
        .child(div().flex_1().min_w(0).truncate().text_color(P.mut).child(`${r.name} · ${r.event}`))
        .child(div().flex_none().text_size(10).text_color(P.dim).child(`${r.sha} · ${ageText(r.at)}`))),
      ].filter(Boolean)),
      asking,
      ...this.status(),
      footer(
        this.ask === "send" ? null : btn("pr-send", t("pr.send"), (cx) => this.askSend(cx, pin),
          { primary: true, disabled: this.busy || !pin, tip:!agent ? t("pr.sendNoAgent") : !failId ? t("pr.sendNoFailure") : null }),
        btn("pr-rerun", t("pr.rerun"), (cx) => this.setAsk("rerun", cx), { disabled: this.busy || !failId, tip: !failId ? t("pr.sendNoFailure") : null }),
        open ? btn("pr-ready", pr.state === "draft" ? t("pr.ready") : t("pr.toDraft"), (cx) => this.setAsk("ready", cx), { disabled: this.busy }) : null,
        open ? btn("pr-merge", t("pr.mergeBtn"), (cx) => this.askMerge(cx), { warn: true, disabled: this.busy || pr.state === "draft" }) : null,
      ));
  }
}
