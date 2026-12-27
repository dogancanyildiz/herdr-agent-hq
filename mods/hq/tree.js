// Sidebar: departments > projects > agents. A click selects the space and shows the work screen;
// a project's ▸ lists its agents, and an agent's ⇄ (or a right click) opens the single-agent move menu.
// Departments are the person's to arrange: "+ department" adds one, a project's ⇄ (or a right
// click) moves it to another department, and a department they added can be removed.

import { div } from "gpui-kit";
import { h_flex, v_flex, InputState, Input } from "gpui-base";
import { spaces, agents, terminals, machines, focused, run, setAgentOrder, appHome, readTextFile, shared, setShared, openOverlay, closeOverlay, props, pickFolder, exec, notify } from "herdr";
import { P, STATUS, ink } from "./kit.js";
import { bindOrg, org, orgSources, naturalDept } from "./org.js";
import { addDepartment, removeDepartment, moveSpace, departmentOrder, reorderDepartments, reorderProjects } from "./orgstore.js";
import { show } from "./nav.js";
import { openAgentMenu } from "./agentmenu.js";
import { openSpace, devRoot, folderName } from "./spaceops.js";
import { addedDepartment, departmentZones, visibleAgentSeats, reorderDecision, projectDropDecision, spaceForFolder, remoteMachines, nextMachine, remoteProject } from "./treehelpers.js";
import { t } from "./i18n/index.js";

bindOrg({ spaces, agents, terminals, appHome, readTextFile, shared });

const ORDER = ["blocked", "done", "working", "idle"];
const ROLE_KEYS = { lead: "pane.roleLead", Frontend: "pane.roleFrontend", Backend: "pane.roleBackend", DevOps: "pane.roleDevops", Test: "pane.roleTest", Docs: "pane.roleDocs", review: "pane.roleReview", helper: "org.role.helper", monitor: "org.role.monitor", break: "org.role.break", agent: "org.role.agent", generalLead: "org.role.generalLead", onCall: "org.role.onCall" };
function zoneStatus(zone) {
  let best = null;
  for (const s of zone.seats) {
    const st = s.agent?.status;
    if (st && (!best || ORDER.indexOf(st) < ORDER.indexOf(best))) best = st;
  }
  return best;
}

function agentOrder(model) {
  const out = [];
  for (const kind of ["dept", "project"]) {
    for (const z of model.zones) {
      if (z.kind !== kind) continue;
      const seats = z.seats.filter((s) => s.agent && !s.stand).sort((a, b) => (b.lead ? 1 : 0) - (a.lead ? 1 : 0));
      for (const s of seats) out.push(s.agent.address);
    }
  }
  return out;
}

const openMove = (z) => { if (shared("hq.demo") === true) return; openOverlay({ mod: "hq", kind: "popup", width: 230, height: 300, props: { role: "move", space: z.space, name: z.name, current: z.dept } }); };

export default class Tree {
  init(_p, cx) {
    this.handle = cx?.focus_handle?.() ?? null; // keyboard for Esc while a header is dragged
    this.adding = false;
    this.hover = null;
    this.open = new Set();
    this.dragDept = null;
    this.dragProj = null; // a project row in flight: { space, dept, x, y, moved, to: { dept, space?, after? } | null }
    this.input = InputState.new({ placeholder: t("tree.departmentName") });
    this.input.on("submit", (_e, cx) => {
      const name = this.input.value();
      this.adding = false;
      const old = shared("hq.org"), next = addDepartment(old, name);
      const dept = addedDepartment(old, next);
      setShared("hq.org", next);
      // The department's room: a space by its name in ~/Development/<name>.
      const dir = dept && folderName(dept.name);
      if (dir) cx.spawn((cx) => openSpace(cx, { name: dept.name, folder: `${devRoot()}/${dir}`, dept: dept.id, mkdir: true }));
      cx.notify();
    });
    this.input.on("blur", (_e, cx) => { if (this.adding) { this.adding = false; cx.notify(); } });
    // New project: asks a name, opens a Herdr space, then files it under the chosen department.
    this.projectDept = null;
    this.projectMachine = null; // where it opens: null is this computer, else a machine's name (kept between projects)
    this.projectInput = InputState.new({ placeholder: t("tree.projectName") });
    this.projectInput.on("submit", (_e, cx) => {
      const name = this.projectInput.value().trim(), dept = this.projectDept;
      this.projectDept = null;
      if (name) this.newProject(name, dept, cx);
      cx.notify();
    });
    this.projectInput.on("blur", (_e, cx) => { if (this.projectDept) { this.projectDept = null; cx.notify(); } });
  }

  askProject(dept, cx) {
    this.adding = false;
    this.projectDept = this.rowDept = dept; // rowDept outlives the blur that clears projectDept
    if (!this.machine()) this.projectMachine = null; // a machine that left is not chosen any more
    this.projectInput.set_value("");
    cx.notify();
    cx.timer.after(40, () => this.projectInput.focus());
  }

  // An existing folder becomes a project: a space already on that folder (also through a symlink) just moves
  // to the department. A department room's folder is only selected, never filed as a project.
  pickExisting(dept, cx) {
    if (shared("hq.demo") === true) return;
    return cx.spawn(async (cx) => {
      const picked = await pickFolder({ prompt: t("tree.pickFolderPrompt") });
      if (!picked) return;
      const folder = String(picked).replace(/\/+$/, "") || "/";
      const r = await exec("realpath", [folder]).catch(() => null);
      const known = spaceForFolder(spaces(), folder, r?.code === 0 ? String(r.stdout).trim() : null);
      if (known) {
        if (org().zones.some((z) => z.kind === "dept" && z.space === known.id)) notify({ title: t("tree.newProject"), body: t("tree.folderIsRoom", { name: known.name }), level: "info" });
        else setShared("hq.org", moveSpace(shared("hq.org"), known.id, dept, naturalDept(known)));
        run("space.select", { id: known.id });
      } else if (!(await openSpace(cx, { name: folder.split("/").pop() || folder, folder, dept }))) {
        notify({ title: t("tree.newProject"), body: t("tree.openFailed", { folder }), level: "error" });
        return;
      }
      show("workview");
    });
  }

  /** The chosen machine while it is still connected, else this computer (null). */
  machine() {
    return remoteMachines(machines()).includes(this.projectMachine) ? this.projectMachine : null;
  }

  newProject(text, dept, cx) {
    const machine = this.machine();
    // The chosen machine left while the row was open: a path typed for it must not open here.
    if (this.projectMachine && !machine) {
      notify({ title: t("tree.newProject"), body: t("tree.machineGone", { name: this.projectMachine }), level: "error" });
      this.projectMachine = null;
      return;
    }
    // Here: start in ~/Development so the person picks the project folder from there.
    const { name, folder } = machine ? remoteProject(text) : { name: text, folder: devRoot() };
    cx.spawn(async (cx) => {
      if (await openSpace(cx, { name, folder, dept, machine })) return;
      notify({ title: t("tree.newProject"), body: t("tree.openFailed", { folder: machine ? `${machine}:${folder ?? "~"}` : folder }), level: "error" });
    });
    show("workview");
  }

  row(z, active) {
    const st = zoneStatus(z), n = visibleAgentSeats(z.seats).length, on = z.space && z.space === active;
    const hovered = this.hover === z.id, open = this.open.has(z.id), demo = shared("hq.demo") === true;
    const d = this.dragProj, mark = d?.moved && d.to?.space && d.to.space === z.space && d.to.dept === z.dept && d.space !== z.space;
    const draggable = z.kind === "project" && Boolean(z.space) && !demo;
    return h_flex().id(`tree-${z.id}`).items_center().gap(6).pl(6).pr(8).h(28)
      .text_color(on ? P.fg : P.mut).when(Boolean(on), (el) => el.bg(P.raised))
      .hover((s) => s.bg(P.raised).text_color(P.fg)).cursor_pointer()
      // The accent edge shows where the dragged project lands: above this row (upper half) or below it.
      .when(Boolean(mark), (el) => el.when(d.to.after, (e2) => e2.border_b(2)).when(!d.to.after, (e2) => e2.border_t(2)).border_color(P.accent))
      .on_hover((h, cx) => {
        this.hover = h ? z.id : (this.hover === z.id ? null : this.hover);
        if (!h && this.dragProj?.to?.row === z.id) this.dragProj.to = null; // left the row: no target
        cx.notify();
      })
      // A project row under a dragged project: before/after by the half. Its own department reorders; another
      // department's row moves it there at that spot. A room row only moves it into that department.
      .on_mouse_move((e, cx) => {
        const dp = this.dragProj;
        if (!dp?.moved || !e.bounds) return;
        const after = e.local_position.y > e.bounds.height / 2, to = this.dragProj.to;
        const next = { row: z.id, dept: z.dept, ...(z.kind === "project" && z.space ? { space: z.space, after } : {}) };
        if (to?.row !== next.row || to?.after !== next.after) { dp.to = next; cx.notify(); }
      })
      .when(draggable, (el) => el.on_mouse_down("left", (e, cx) => { this.suppressClick = false; this.dragProj = { space: z.space, dept: z.dept, to: null, x: e.position.x, y: e.position.y }; this.handle?.focus(); }))
      .on_click(() => { if (this.suppressClick) { this.suppressClick = false; return; } if (shared("hq.demo") === true) return; if (z.space) run("space.select", { id: z.space }); show("workview"); })
      .on_mouse_down("right", (_e, cx) => { cx.stop_propagation(); if (z.space) openMove(z); })
      .child(div().id(`tree-open-${z.id}`).w(12).flex_none().text_size(10).text_color(n ? P.dim : P.chrome)
        .when(n > 0, (el) => el.hover((s) => s.text_color(P.fg)).on_click((_e, cx) => {
          cx.stop_propagation();
          if (open) this.open.delete(z.id); else this.open.add(z.id);
          cx.notify();
        }))
        .child(open ? "▾" : "▸"))
      .child(div().w(7).h(7).flex_none().bg(STATUS[st] ?? P.dim))
      .child(div().flex_1().min_w(0).truncate().child(z.name))
      .when(hovered && Boolean(z.space) && shared("hq.demo") !== true, (el) => el.child(div().id(`tree-move-${z.id}`).px(5).text_color(P.mut).tooltip(t("tree.moveProject"))
        .hover((s) => s.text_color(P.accent)).on_click((_e, cx) => { cx.stop_propagation(); openMove(z); }).child("⇄")))
      .child(div().w(18).flex_none().text_right().text_color(P.dim).child(String(n)));
  }

  agentRow(seat, names) {
    const a = seat.agent, name = names.get(a.address) || a.name, key = `ag-${a.address}`;
    const hovered = this.hover === key;
    const menu = () => openAgentMenu({ address: a.address, name });
    return h_flex().id(`tree-${key}`).items_center().gap(6).pl(38).pr(8).h(24).text_size(11).text_color(P.mut)
      .hover((s) => s.bg(P.raised).text_color(P.fg)).cursor_pointer()
      .on_hover((h, cx) => { this.hover = h ? key : (this.hover === key ? null : this.hover); cx.notify(); })
      .on_click(() => { if (shared("hq.demo") === true) return; show("workview"); run("agent.focus", { terminal: a.address }); })
      .on_mouse_down("right", (_e, cx) => { cx.stop_propagation(); menu(); })
      .child(div().w(5).h(5).flex_none().bg(STATUS[a.status] ?? P.dim))
      .child(div().flex_1().min_w(0).truncate().child(name))
      .when(hovered && shared("hq.demo") !== true, (el) => el.child(div().id(`tree-agmove-${a.address}`).px(5).text_color(P.mut).tooltip(t("tree.moveAgent"))
        .hover((s) => s.text_color(P.accent)).on_click((_e, cx) => { cx.stop_propagation(); menu(); }).child("⇄")))
      .child(div().flex_none().text_color(P.dim).child(ROLE_KEYS[seat.role] ? t(ROLE_KEYS[seat.role]) : seat.role));
  }

  render() {
    const model = org();
    const { spaces: sourceSpaces, agents: sourceAgents } = orgSources();
    const demo = shared("hq.demo") === true;
    const remotes = remoteMachines(machines()), machine = this.machine();
    const active = demo ? sourceSpaces.find((s) => s.active)?.id ?? null : focused()?.space ?? sourceSpaces.find((s) => s.active)?.id ?? null;
    if (!demo) setAgentOrder(agentOrder(model));
    const names = new Map(sourceAgents.map((a) => [a.address, a.pane_name]));

    const store = shared("hq.org") ?? {};
    const order = departmentOrder(store, model);
    const groups = order.map((id) => model.departments.find((d) => d.id === id)).filter(Boolean).map((d) => ({
      ...d,
      // the department's own room first, then its projects
      zones: departmentZones(model.zones, d.id),
    }));

    const head = (g) => {
      const hovered = this.hover === `dept-${g.id}`;
      const d = this.dragDept, dropHere = d?.moved && d.to === g.id && d.from !== g.id;
      const p = this.dragProj, moveHere = p?.moved && p.to?.dept === g.id && p.dept !== g.id; // a project moving in
      // The accent edge shows where the dragged header lands: above this one (upper half) or below it.
      return h_flex().id(`tree-dept-${g.id}`).px(12).pt(10).pb(4).gap(6).items_center()
        .when(!demo, (el) => el.cursor_grab())
        .when(Boolean(dropHere), (el) => el.bg(P.line).when(d.after, (e2) => e2.border_b(2)).when(!d.after, (e2) => e2.border_t(2)).border_color(P.accent))
        .when(Boolean(moveHere), (el) => el.bg(P.line))
        .on_hover((h, cx) => {
          this.hover = h ? `dept-${g.id}` : (this.hover === `dept-${g.id}` ? null : this.hover);
          if (!h && this.dragDept?.to === g.id) this.dragDept.to = null; // left the header: no target
          if (!h && this.dragProj?.to?.row === `head-${g.id}`) this.dragProj.to = null;
          cx.notify();
        })
        // The target is the header under the pointer, before or after it by which half the pointer is in.
        .on_mouse_move((e, cx) => {
          const dp = this.dragProj;
          if (dp?.moved && dp.to?.row !== `head-${g.id}`) { dp.to = { row: `head-${g.id}`, dept: g.id }; cx.notify(); }
          const dd = this.dragDept;
          if (!dd?.moved || !e.bounds) return;
          const after = e.local_position.y > e.bounds.height / 2;
          if (dd.to !== g.id || dd.after !== after) { dd.to = g.id; dd.after = after; cx.notify(); }
        })
        // Drag a header onto another to reorder departments; the order drives the floor's columns.
        .on_mouse_down("left", (e, cx) => { if (demo) return; cx.stop_propagation(); this.dragDept = { from: g.id, to: null, after: false, x: e.position.x, y: e.position.y }; this.handle?.focus(); })
        .child(div().flex_1().min_w(0).truncate().font_semibold().text_color(ink(g.color)).child(g.name.toLocaleUpperCase(shared("hq.lang") === "tr" ? "tr" : "en")))
        .when(hovered && !demo, (el) => el.child(div().id(`tree-addproj-${g.id}`).px(4).text_color(P.mut).cursor_pointer()
          .tooltip(t("tree.addProject")).hover((s) => s.text_color(P.accent))
          .on_click((_e, cx) => { cx.stop_propagation(); this.askProject(g.id, cx); }).child("+")))
        .when(hovered && !demo && !g.builtin, (el) => el.child(div().id(`tree-del-${g.id}`).px(4).text_color(P.mut).cursor_pointer()
          .tooltip(t("tree.removeDepartment")).hover((s) => s.text_color(P.red))
          .on_click((_e, cx) => { cx.stop_propagation(); setShared("hq.org", removeDepartment(shared("hq.org"), g.id)); cx.notify(); }).child("×")))
        .child(div().text_size(10).text_color(P.dim).child(String(g.zones.length)));
    };

    const foot = (id, label, action) =>
      div().id(id).h(24).flex().items_center().text_color(P.dim).cursor_pointer().hover((s) => s.text_color(P.fg)).on_click(action).child(label);

    return v_flex().size_full().bg(P.chrome).text_size(12).text_color(P.fg)
      .when(Boolean(this.handle), (el) => el.track_focus(this.handle))
      .on_key_down((e, cx) => { if ((this.dragDept || this.dragProj) && (e.key === "escape" || e.keystroke === "escape")) { cx.stop_propagation(); this.dragDept = null; this.dragProj = null; cx.notify(); } })
      .when(Boolean(this.dragDept?.moved || this.dragProj?.moved), (el) => el.cursor_grabbing())
      .on_window_mouse_move((e, cx) => {
        const key = this.dragDept ? "dragDept" : this.dragProj ? "dragProj" : null, d = key && this[key];
        if (!d) return;
        if (e.pressed_button !== "left") { this[key] = null; cx.notify(); return; }
        if (!d.moved && Math.hypot(e.position.x - d.x, e.position.y - d.y) >= 4) { d.moved = true; cx.notify(); }
      })
      .on_window_mouse_up("left", (_e, cx) => {
        const d = this.dragDept, p = this.dragProj; this.dragDept = null; this.dragProj = null;
        // A real drag (past the threshold) must not also fire the row's click (select + Work screen).
        this.suppressClick = Boolean(p?.moved || d?.moved);
        const demo = shared("hq.demo") === true, move = reorderDecision(d, demo), drop = projectDropDecision(p, demo);
        const shownOf = (dept) => groups.find((g) => g.id === dept)?.zones.filter((z) => z.kind === "project" && z.space).map((z) => z.space) ?? [];
        if (move) setShared("hq.org", reorderDepartments({ ...(shared("hq.org") ?? {}), order }, move.from, move.to, move.after));
        if (drop?.kind === "reorder") {
          setShared("hq.org", reorderProjects(shared("hq.org"), drop.dept, drop.from, drop.to, drop.place, shownOf(drop.dept)));
        }
        if (drop?.kind === "move") {
          const space = spaces().find((s) => s.id === drop.space);
          if (space) {
            // moveSpace appends; a drop on a row then takes the same before/after slot the edge showed.
            let next = moveSpace(shared("hq.org"), space.id, drop.dept, naturalDept(space));
            if (drop.to) next = reorderProjects(next, drop.dept, drop.space, drop.to, drop.place, shownOf(drop.dept));
            setShared("hq.org", next);
          }
        }
        cx.notify();
      })
      .child(v_flex().id("hq-tree").flex_1().min_h(0).overflow_y_scrollbar().py(6).children(
        groups.flatMap((g) => [
          head(g),
          ...(g.zones.length ? g.zones.flatMap((z) => [
              this.row(z, active),
              ...(this.open.has(z.id) ? visibleAgentSeats(z.seats).map((s) => this.agentRow(s, names)) : []),
            ])
            : [div().pl(20).h(24).flex().items_center().text_color(P.dim).text_size(11).child(t("tree.empty"))]),
        ]),
      ))
      .child(v_flex().border_t(1).border_color(P.line).px(12).py(6)
        .when(!demo && Boolean(this.projectDept), (el) => el
          .child(div().h(18).text_size(10).text_color(P.dim)
            .child(t("tree.newProjectLabel", { name: model.departments.find((d) => d.id === this.projectDept)?.name ?? "" })))
          .child(div().id("tree-project-input").h(24).px(4).mb(4).border(1).border_color(P.accent).bg(P.bg)
            .child(Input.new(this.projectInput).h_full().text_size(12).text_color(P.fg)))
          // mouse_down, not click: the input's blur would close this row before a click lands.
          // Other machines, when any is connected: a press steps to the next one. The blur it causes
          // closes the row, so the row is opened again with what was typed.
          .when(remotes.length > 0, (e2) => e2.child(div().id("tree-project-machine").h(22).flex().items_center().text_size(11)
            .text_color(machine ? P.accent : P.mut).cursor_pointer().hover((s) => s.text_color(P.accent))
            .on_mouse_down("left", (_e, cx) => {
              cx.stop_propagation();
              const dept = this.rowDept; // not projectDept: the blur may already have cleared it
              this.projectMachine = nextMachine(remotes, machine);
              cx.notify();
              cx.timer.after(40, (cx) => { this.projectDept = dept; this.projectInput.focus(); cx.notify(); });
            })
            .child(div().truncate().child(t("tree.projectMachine", { name: machine ?? t("status.thisComputer") })))))
          // The folder picker is local: on another machine the folder is typed into the name field.
          .child(machine
            ? div().h(22).mb(4).flex().items_center().text_size(11).text_color(P.dim).child(div().truncate().child(t("tree.remoteHint")))
            : div().id("tree-project-folder").h(22).mb(4).flex().items_center().text_size(11).text_color(P.mut)
                .cursor_pointer().hover((s) => s.text_color(P.accent))
                .on_mouse_down("left", (_e, cx) => { cx.stop_propagation(); const dept = this.projectDept; this.projectDept = null; this.pickExisting(dept, cx); cx.notify(); })
                .child(t("tree.chooseFolder"))))
        .when(!demo, (el) => el.child(this.adding
          ? div().id("tree-dept-input").h(24).px(4).border(1).border_color(P.accent).bg(P.bg)
              .child(Input.new(this.input).h_full().text_size(12).text_color(P.fg))
          : foot("tree-new-dept", t("tree.newDepartment"), (_e, cx) => {
              this.adding = true; this.projectDept = null; this.input.set_value(""); cx.notify();
              cx.timer.after(40, () => this.input.focus());
            })))
        .when(!demo && !this.projectDept, (el) => el.child(foot("tree-new-project", t("tree.newProject"), (_e, cx) => this.askProject("development", cx)))));
  }
}

// Popup: pick the department a project belongs to.
export class Move {
  init(p) {
    const pr = props() ?? p ?? {};
    this.space = pr.space; this.name = pr.name ?? ""; this.current = pr.current; this.overlay = pr.overlay;
  }

  render() {
    const model = org();
    const space = spaces().find((s) => s.id === this.space);
    const natural = space ? naturalDept(space) : null;
    return v_flex().size_full().bg(P.raised).border(1).border_color(P.line2).p(6).gap(2).text_size(12).text_color(P.fg)
      .child(div().px(6).py(4).text_size(10).text_color(P.dim).child(`${this.name} · ${t("tree.moveDepartment")}`.toLocaleUpperCase(shared("hq.lang") === "tr" ? "tr" : "en")))
      .children(model.departments.map((d) => {
        const here = d.id === this.current;
        return h_flex().id(`move-${d.id}`).h(28).px(6).gap(8).items_center().cursor_pointer()
          .hover((s) => s.bg(P.line))
          .on_click(() => {
            setShared("hq.org", moveSpace(shared("hq.org"), this.space, d.id, natural));
            if (this.overlay) closeOverlay(this.overlay);
          })
          .child(div().w(8).h(8).flex_none().bg(ink(d.color)))
          .child(div().flex_1().truncate().child(d.name))
          .when(here, (el) => el.child(div().text_color(P.accent).child("✓")));
      }));
  }
}
