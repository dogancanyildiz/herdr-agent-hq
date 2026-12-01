// Popup: move one agent by writing org.dept / org.project terminal labels.
// Pure helpers between the markers are extracted by agentmenu.test.mjs (no herdr).

import { div } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import {
  spaces, agents, terminals, hc, openOverlay, closeOverlay, props, checking,
  appHome, readTextFile, shared, setShared, run, notify,
} from "herdr";
import { P } from "./kit.js";
import { bindOrg, org } from "./org.js";
import { openSpace, moveTerminal, devRoot, folderName } from "./spaceops.js";
import { t } from "./i18n/index.js";

bindOrg({ spaces, agents, terminals, appHome, readTextFile, shared });

// <pure>
/**
 * Labels to pass after the terminal address to `hc label`.
 * `key=` removes that label (herdr-core).
 *
 * @param {"project"|"dept"|"shared"|"reset"} kind
 * @param {{ dept?: string, project?: string }} target
 * @returns {string[]}
 */
export function moveLabels(kind, target = {}) {
  if (kind === "reset") return ["org.dept=", "org.project="];
  if (kind === "shared") return ["org.dept=shared", "org.project="];
  if (kind === "dept") {
    const dept = String(target.dept ?? "").trim();
    if (!dept) return [];
    return [`org.dept=${dept}`, "org.project="];
  }
  if (kind === "project") {
    const dept = String(target.dept ?? "").trim();
    const project = String(target.project ?? "").trim();
    if (!dept || !project) return [];
    return [`org.dept=${dept}`, `org.project=${project}`];
  }
  return [];
}

/** Menu rows for every department: always a room row, then that dept's projects. */
export function moveMenuRows(departments, zones, here, roomLabel = (name) => `${name} room`) {
  const rows = [];
  for (const d of departments ?? []) {
    rows.push({
      id: `agent-move-dept-${d.id}`,
      label: roomLabel(d.name),
      kind: "dept",
      target: { dept: d.id },
      mark: here === `dept:${d.id}`,
    });
    for (const z of (zones ?? []).filter((z) => z.kind === "project" && z.dept === d.id)) {
      rows.push({
        id: `agent-move-${z.id}`,
        label: z.name,
        kind: "project",
        target: { dept: d.id, project: z.name },
        mark: here === z.id,
      });
    }
  }
  return rows;
}

/**
 * How a move is done. A target with a local Herdr space, or a custom department (its room is
 * opened on demand), takes the whole tab there; remote terminals or targets and the shared
 * lounge are labels only.
 * @returns {{ physical: boolean, spaceId: string|null, openDept: {id,name}|null }}
 */
export function movePlan(model, terminal, kind, target = {}) {
  const zone = kind === "dept" ? model.zones.find((z) => z.id === `dept:${target.dept}`)
    : kind === "project" ? model.zones.find((z) => z.kind === "project" && z.name === target.project) : null;
  const dept = kind === "dept" ? model.departments.find((d) => d.id === target.dept) ?? null : null;
  const physical = String(terminal).includes("/") ? false
    : zone?.space ? !zone.space.includes("/") : Boolean(dept && !dept.builtin);
  return { physical, spaceId: physical ? (zone?.space ?? null) : null, openDept: physical && !zone?.space ? dept : null };
}

/** Non-null message when `hc label` failed (missing/nonzero code). */
export function hcFailMessage(r, fallback = "hc label failed") {
  if (r?.code !== 0) return String(r?.stderr ?? "").trim() || fallback;
  return null;
}

export function moveMenuHeight(rowCount, departmentCount) {
  return Math.max(240, Math.min(620, 130 + rowCount * 26 + departmentCount * 24));
}
const ROLE_LABELS = { lead: "lead", review: "review", helper: "helper", monitor: "monitor", break: "break", agent: "agent", generalLead: "generalLead", onCall: "onCall", Frontend: "frontend", Backend: "backend", DevOps: "devops", Test: "test", Docs: "docs" };
export const roleLabel = (role, translate) => ROLE_LABELS[role] ? translate(`org.role.${ROLE_LABELS[role]}`) : role;
export function roleValue(label, translate) {
  const paneKeys = { lead: "pane.roleLead", review: "pane.roleReview", Frontend: "pane.roleFrontend", Backend: "pane.roleBackend", DevOps: "pane.roleDevops", Test: "pane.roleTest", Docs: "pane.roleDocs" };
  return Object.entries(ROLE_LABELS).find(([role, key]) => label === translate(`org.role.${key}`) || paneKeys[role] && label === translate(paneKeys[role]))?.[0] ?? label;
}
// </pure>

export const ROLE_CHOICES = () => ["pane.roleLead", "pane.roleFrontend", "pane.roleBackend", "pane.roleDevops", "pane.roleTest", "pane.roleDocs", "pane.roleReview"].map(t);
export function openAgentMenu(agent) {
  if (!agent?.address || shared("hq.demo") === true) return;
  // Tall enough to show every department without scrolling (custom ones sit at the bottom).
  const model = org();
  const rows = moveMenuRows(model.departments, model.zones, null, (name) => t("tree.room", { name })).length;
  const height = moveMenuHeight(rows, model.departments.length);
  openOverlay({
    mod: "hq", kind: "popup", width: 250, height,
    props: { role: "agent", terminal: agent.address, name: agent.name ?? agent.address },
  });
}

export class AgentMenu {
  init(p) {
    const pr = props() ?? p ?? {};
    this.terminal = pr.terminal;
    this.name = pr.name ?? "";
    this.overlay = pr.overlay;
    this.err = null;
    this.busy = false;
  }

  // The move outlives this popup: hand it to the nav copy (always there) and close.
  apply(kind, target, cx) {
    if (this.busy || !this.terminal || checking() || shared("hq.demo") === true) return;
    if (!moveLabels(kind, target).length) return;
    this.busy = true;
    setShared("hq.move", { terminal: this.terminal, kind, target, at: Date.now() });
    if (this.overlay) closeOverlay(this.overlay);
    cx.notify();
  }

  render() {
    const model = org();
    let here = null;
    for (const z of model.zones) {
      if (z.seats.some((s) => s.agent?.address === this.terminal && !s.stand)) {
        here = z.id;
        break;
      }
    }
    const terms = terminals();
    const labels = terms.find((t) => t.address === this.terminal)?.labels ?? {};
    if (labels["org.dept"] === "shared") here = "shared";

    const row = (id, label, kind, target, mark) =>
      h_flex().id(id).h(26).px(6).gap(8).items_center().cursor_pointer()
        .hover((s) => s.bg(P.line))
        .on_click((_e, cx) => this.apply(kind, target, cx))
        .child(div().flex_1().truncate().child(label))
        .when(mark, (el) => el.child(div().text_color(P.accent).child("✓")));

    const groups = [];
    for (const d of model.departments) {
      groups.push(
        div().px(6).pt(8).pb(2).text_size(10).font_semibold().text_color(d.color)
          .child(d.name.toLocaleUpperCase(shared("hq.lang") === "tr" ? "tr" : "en")),
      );
      for (const r of moveMenuRows([d], model.zones, here, (name) => t("tree.room", { name }))) {
        groups.push(row(r.id, r.label, r.kind, r.target, r.mark));
      }
    }

    return v_flex().size_full().bg(P.raised).border(1).border_color(P.line2).p(6).gap(1).text_size(12).text_color(P.fg)
      .child(div().px(6).py(4).text_size(10).text_color(P.dim)
        .child(`${this.name} · ${this.busy ? t("agentMenu.moving") : t("agentMenu.move")}`.toLocaleUpperCase(shared("hq.lang") === "tr" ? "tr" : "en")))
      .when(Boolean(this.err), (el) => el.child(div().px(6).text_color(P.red).child(this.err)))
      // shortcut: plain rows (a flex_1 scroll box collapsed to zero height in this popup); the
      // popup is sized to fit up to 620px, add a working scroll box if menus outgrow that.
      .children(groups)
      .child(row("agent-move-shared", t("agentMenu.shared"), "shared", {}, here === "shared"))
      .child(div().h(1).bg(P.line).my(4))
      .child(div().id("agent-move-reset").h(26).px(6).flex().items_center().text_color(P.mut).cursor_pointer()
        .hover((s) => s.text_color(P.fg).bg(P.line))
        .on_click((_e, cx) => this.apply("reset", {}, cx))
        .child(t("agentMenu.reset")));
  }
}

/** Clears org.dept / org.project on the terminals in shared("hq.relabel") (a project dropped on the floor). */
export async function clearOrgLabels(cx, req) {
  if (shared("hq.demo") === true) return;
  for (const terminal of Array.isArray(req?.terminals) ? req.terminals : []) {
    const fail = hcFailMessage(await hc(["label", terminal, ...moveLabels("reset")]), t("agentMenu.labelFailed"));
    if (fail) { notify({ title: t("agentMenu.moveFailed"), body: fail, level: "error" }); return; }
  }
}

/** Runs a move request from shared("hq.move"); called by the nav copy. Errors become a toast. */
export async function performMove(cx, req) {
  if (shared("hq.demo") === true) return;
  const { terminal, kind, target } = req ?? {};
  const labels = moveLabels(kind, target);
  if (!terminal || !labels.length) return;
  const plan = movePlan(org(), terminal, kind, target);
  const here = terminals().find((t) => t.address === terminal)?.labels?.["herdr.space"] ?? null;
  try {
    // Labels go only after the tab moved, so a failed move keeps the old placement.
    if (plan.physical) {
      let spaceId = plan.spaceId;
      if (!spaceId) {
        const dir = folderName(plan.openDept.name);
        spaceId = dir ? await openSpace(cx, { name: plan.openDept.name, folder: `${devRoot()}/${dir}`, dept: plan.openDept.id, mkdir: true, focus: false }) : null;
        if (!spaceId) throw new Error(t("tree.moveFailed"));
      }
      if (spaceId !== here) {
        const err = await moveTerminal(cx, terminal, spaceId);
        if (err) throw new Error(t(`spaceOps.${err}`));
      }
    }
    const r = await hc(["label", terminal, ...(plan.physical ? moveLabels("reset") : labels)]);
    const fail = hcFailMessage(r, t("agentMenu.labelFailed"));
    if (fail) throw new Error(fail);
  } catch (e) {
    notify({ title: t("agentMenu.moveFailed"), body: String(e?.message ?? e), level: "error" });
  }
}
