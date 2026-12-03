import { promptDialog } from "./ui.js";
import { WaypointHandles } from "./waypoint-editor.js";
import { visualBounds } from "./groups.js";
import { paletteFor } from "./appearance.js";
import { bindColorPicker, colorPicker, syncSwatches } from "./color-picker.js";
import { getNode, state, snapshot, commit } from "./state.js";
import { getGroup, isEffectivelyHidden, isEffectivelyLocked } from "./item-tree.js";
import { anchorPoint, nearestPort } from "./path-geometry.js";
import { createEdge, redirectEndpoint, renderEdges } from "./connections.js";
import { addLinkedChild } from "./linked-child.js";

function childDrop(canvas, e) {
  const hit = document.elementFromPoint(e.clientX, e.clientY);
  if (!hit || !canvas.viewport.contains(hit) || hit.closest(".board-node,.axis,.group-heading,[data-edge],button,.minimap,.zoom-controls,#path-tools")) return null;
  const group = getGroup(hit.closest(".group-box")?.dataset.id);
  if (group && (group.collapsed || isEffectivelyLocked(group) || isEffectivelyHidden(group))) return null;
  return { ...canvas.screenToWorld({ x: e.clientX, y: e.clientY }), groupId: group?.id };
}

export class PathEditing {
  constructor(canvas) {
    this.canvas = canvas;
    this.waypoints = new WaypointHandles(canvas);
    this.bar = document.querySelector("#path-tools");
    this.handles = [...document.querySelectorAll("[data-path-end]")];
    for (const handle of this.handles) {
      handle.addEventListener("pointerdown", (event) => {
        const edge = this.selectedEdge();
        if (event.button !== 0 || !edge || canvas.shouldPan(event)) return;
        const end = handle.dataset.pathEnd;
        const fixed = end === "from" ? "to" : "from";
        this.start(event, edge[fixed], edge[fixed + "Anchor"], edge, end);
      });
      handle.addEventListener("click", (event) => {
        if (event.detail === 0) this.bar.querySelector("[data-path-properties]").click();
      });
    }
    this.bar.querySelector("[data-path-label]").onclick = async () => {
      const edge = this.selectedEdge(), board = state.board;
      if (!edge || edge.locked) return;
      const text = await promptDialog({ title:"Path text", label:"Text on connection", value:edge.label || "", confirmLabel:"Apply" });
      if (text !== null && state.board === board && this.selectedEdge() === edge) this.style("label",text);
    };
    this.pickerHost = this.bar.querySelector("[data-path-picker]");
    bindColorPicker(this.pickerHost);
    this.bar.addEventListener("change", (event) => {
      const field = event.target.dataset.pathField;
      if (field) this.style(field, event.target.value);
    });
  }

  selectedEdge() {
    return state.board?.edges.find((edge) => edge.id === state.selectedEdge);
  }

  style(field, value) {
    const edge = this.selectedEdge();
    if (!edge || edge.locked || edge[field] === value) return;
    snapshot();
    edge[field] = value;
    commit("path-style", false);
    this.canvas.refresh("path-style");
  }

  sync() {
    const edge = this.selectedEdge();
    const from = edge && getNode(edge.from);
    const to = edge && getNode(edge.to);
    const editable = from && to && !edge.hidden && !edge.locked && !isEffectivelyHidden(from) && !isEffectivelyHidden(to);
    this.bar.hidden = !editable;
    for (const handle of this.handles) {
      handle.hidden = !editable || Boolean(this.cancel);
      if (!editable) continue;
      const end = handle.dataset.pathEnd;
      const p = anchorPoint(end === "from" ? from : to, edge[end + "Anchor"], edge[end + "Offset"]);
      handle.style.left = p.x + "px";
      handle.style.top = p.y + "px";
    }
    if (!editable) return;
    this.bar.querySelector('[data-path-field="style"]').value = edge.style || "solid";
    const settings = state.board.settings;
    if (this.pickerHost.firstElementChild?.dataset.palette !== paletteFor(settings).id) {
      this.pickerHost.innerHTML = colorPicker(settings, edge.color, "color", "Path color", true);
    }
    syncSwatches(this.pickerHost.firstElementChild, edge.color || "#cbd2d0");
  }

  dropTarget(event, fixedId, world) {
    const { canvas } = this;
    const hit = document.elementFromPoint(event.clientX, event.clientY);
    if (!hit || !canvas.viewport.contains(hit) || hit.closest("#path-tools,.zoom-controls,.minimap,.create-fab")) return null;
    const tolerance = (event.pointerType === "touch" ? 14 : 8) / state.board.viewport.zoom;
    const radius = event.ctrlKey || event.metaKey ? 0 : tolerance;
    const direct = hit.closest(".board-node");
    if (direct) {
      const node = getNode(direct.dataset.id);
      return node && node.id !== fixedId && !isEffectivelyLocked(node) ? nearestPort(node, world, radius) : null;
    }
    // An endpoint on the right or bottom border can be just outside the card's hit box.
    let best = null;
    for (const node of state.board.nodes) {
      if (node.id === fixedId) continue;
      const distance = Math.hypot(world.x - node.x - node.w / 2, world.y - node.y - node.h / 2);
      if (distance > Math.hypot(node.w, node.h) / 2 + tolerance || isEffectivelyHidden(node) || isEffectivelyLocked(node)) continue;
      const port = nearestPort(node, world, radius);
      if (port.distance <= tolerance && (!best || port.distance <= best.distance)) best = port;
    }
    return best;
  }

  start(event, fixedId, side, edge = null, end = "to", sourceOffset = .5) {
    event.preventDefault();
    event.stopPropagation();
    this.cancel?.();
    const { canvas } = this;
    const fixedEnd = end === "to" ? "from" : "to";
    const fixed = anchorPoint(getNode(fixedId), side, edge?.[fixedEnd + "Offset"] ?? sourceOffset);
    const board = state.board;
    let snap = null;
    let moved = false;
    const controller = new AbortController();
    const options = { signal: controller.signal };
    const finish = () => {
      controller.abort();
      this.cancel = null;
      canvas.preview = null;
      canvas.setConnectionSnap(null);
      canvas.refresh("connection");
    };
    this.cancel = finish;
    this.waypoints.sync(null);
    this.sync();
    const update = (e) => {
      const world = canvas.screenToWorld({ x: e.clientX, y: e.clientY });
      snap = this.dropTarget(e, fixedId, world);
      canvas.setConnectionSnap(snap);
      const moving = snap?.point || { ...world, normal: { x: -fixed.normal.x, y: -fixed.normal.y } };
      const fixedBox = visualBounds(getNode(fixedId)), movingBox = snap && visualBounds(getNode(snap.nodeId));
      canvas.preview = {
        sourceBox: end === "to" ? fixedBox : movingBox, targetBox: end === "to" ? movingBox : fixedBox,
        start: end === "to" ? fixed : moving, end: end === "to" ? moving : fixed,
        fromId: end === "to" ? fixedId : snap?.nodeId, toId: end === "to" ? snap?.nodeId : fixedId, waypoints: edge?.waypoints,
        edgeId: edge?.id, type: edge?.connectionType === "inherit" ? null : edge?.connectionType,
      };
      renderEdges(canvas.edgesLayer, canvas.preview);
    };
    document.addEventListener("pointermove", (e) => {
      if (e.pointerId !== event.pointerId) return;
      if (canvas.isGesturing() || state.board !== board) return finish();
      if (!moved && Math.hypot(e.clientX - event.clientX, e.clientY - event.clientY) < 3) return;
      moved = true;
      update(e);
    }, options);
    document.addEventListener("pointerup", (e) => {
      if (e.pointerId !== event.pointerId) return;
      if (moved && state.board === board && !canvas.isGesturing()) {
        update(e);
        if (snap && edge) redirectEndpoint(edge, end, snap);
        else if (snap) createEdge(fixedId, snap.nodeId, side, snap.anchor, snap.offset, sourceOffset);
        else if (!edge) {
          const drop = childDrop(canvas, e);
          if (drop) addLinkedChild(fixedId, drop, side, sourceOffset);
        }
      }
      finish();
    }, options);
    document.addEventListener("pointercancel", (e) => { if (e.pointerId === event.pointerId) finish(); }, options);
    document.addEventListener("keydown", (e) => {
      if (e.key === "Escape") { e.preventDefault(); e.stopImmediatePropagation(); finish(); }
    }, { ...options, capture: true });
    window.addEventListener("blur", finish, options);
  }
}
