// HQ: one mod, many copies. The layout (layouts/agent-hq.json) gives each copy props { role }:
//   nav     the screen switcher above the stage
//   tree    the sidebar: departments > projects
//   today   TODAY: what needs a look first
//   map     MAP: every agent, who works with whom, who waits for you
//   termbar the title bar of the floating terminal window
//   usage   KULLANIM: quota and token boards
//   projects  PROJELER: each repository's six corners
//   save    TASARRUF: rtk savings and coverage
//   skills  SKILLSHARE: distribution and library
//   ops     OPS: machines, uptime, duty
//   brand   the logo row, and with { footer: true } the sidebar footer
//   status  the bottom status bar
//   pane    the header on every pane (the layout passes { pane, terminal })
//   move    popup: move a project to another department
//   hire    popup: start an agent or a terminal in a project
//   agent   popup: move one agent via org.dept / org.project labels
//   data    invisible: the single fetcher that fills shared("hq.*")
//   branches  popup: the branch switcher (nav branch chip)
//   sync    popup: push / pull / fetch / stash (nav ⇅ chip)
//   pr      popup: the branch's pull request and CI (nav PR and CI chips)
//   asks    popup: what each waiting agent asks, with a reply field (status-bar blocked pill)
//   theme   popup: the light and dark themes (nav ▾ beside ☀/☾)
// Views only read data (kit.js `data(key)`); only `data` runs programs. See docs/CONTRACT.md.
//
// `herdr-app check` loads a mod with no props. Then every role is built and rendered once
// with the fixtures, so the check exercises all of them instead of an empty view.

import { View, div } from "gpui-kit";
import { v_flex } from "gpui-base";
import { props, checking, nextCommand, shared, setShared } from "herdr";
import { t } from "./i18n/index.js";
import { targetAgent } from "./voice.js";
import Nav from "./nav.js";
import Tree, { Move } from "./tree.js";
import MapBoard from "./map.js";
import { Hire } from "./hire.js";
import { TermBar } from "./termwin.js";
import Today from "./today.js";
import Usage from "./usage.js";
import Projects from "./projects.js";
import Save from "./save.js";
import Skills from "./skills.js";
import Ops from "./ops.js";
import Data from "./data.js";
import { Brand, Status, Pane, BrandMenu, LangPicker } from "./chrome.js";
import { AgentMenu } from "./agentmenu.js";
import { Branches, Sync } from "./gitpop.js";
import { PrPop } from "./prpop.js";
import { Asks } from "./asks.js";
import { ThemeMenu } from "./thememenu.js";

const ROLES = { nav: Nav, tree: Tree, today: Today, map: MapBoard, termbar: TermBar, usage: Usage, projects: Projects, save: Save, skills: Skills, ops: Ops, data: Data, hire: Hire, move: Move, agent: AgentMenu, brand: Brand, status: Status, pane: Pane, brandmenu: BrandMenu, lang: LangPicker, branches: Branches, sync: Sync, pr: PrPop, asks: Asks, theme: ThemeMenu };

// Herdr hands a key-bound `hq.<command>` to just one copy of this mod, not necessarily the nav that does the
// work. So every copy listens and turns the command into a stamped shared request; nav runs it. A second
// copy getting the same command within half a second adds nothing.
function listenCommands(cx) {
  cx.spawn(async () => {
    for (;;) {
      const c = await nextCommand();
      const key = c === "voice" ? "hq.voiceReq" : c === "demo" ? "hq.demoReq" : null;
      if (!key || Date.now() - (shared(key)?.at ?? 0) < 500) continue;
      if (c === "voice") {
        const terminal = shared("hq.voice")?.terminal ?? targetAgent();
        if (terminal) setShared(key, { terminal, at: Date.now() });
      } else setShared(key, { at: Date.now() });
    }
  });
}

export default class Hq extends View {
  init(p, cx) {
    const pr = props() ?? p ?? {};
    if (!pr.role && checking()) {
      this.all = Object.entries(ROLES).filter(([role]) => role !== "pane").map(([role, R]) => { const v = new R(); v.init?.({ role }, cx); return v; });
      return;
    }
    listenCommands(cx);
    // A pane header gets { pane, terminal }; treat it as the pane role even without one.
    const R = ROLES[pr.role] ?? (pr.pane ? Pane : null);
    this.role = R ? new R() : null;
    this.role?.init?.(pr, cx);
  }

  render(cx) {
    if (this.all) return v_flex().children(this.all.map((v) => div().w(1200).h(800).child(v.render(cx))));
    if (!this.role) return div().child(t("common.noRole", { role: props()?.role ?? "" }));
    return this.role.render(cx);
  }

  async close(cx) {
    await this.role?.close?.(cx);
  }
}
