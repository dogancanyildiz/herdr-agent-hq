// Vendored from https://github.com/rabeeh-ta/herdr-git-graph (mods/git-graph) at
// 285dc20788e5e0a0d4383d758bfff80e9286f738, MIT (see LICENSE here). Renamed to
// hq-graph so it can sit beside an installed gallery copy, and its self-update
// check (update.js and the header's update button) removed: this copy updates with HQ.
import { View } from "gpui-kit";
import { props } from "herdr";
import { Graph } from "./graph.js";
import { Menu } from "./menu.js";
import { Dialog } from "./dialog.js";
import { Settings } from "./settings.js";

// One mod, several roles: the graph (a panel or a pane), and over the window the
// right-click menu, the dialogs its actions ask first and the Manygit settings
// (props.role).
export default class HqGraph extends View {
  init(_props, cx) {
    const role = props()?.role;
    this.part = role === "menu" ? new Menu() : role === "dialog" ? new Dialog() : role === "settings" ? new Settings() : new Graph();
    this.part.init(cx);
  }

  render(cx) { return this.part.render(cx); }
}
