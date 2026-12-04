import { setupDrawPanel } from "./draw-panel.js";
import { editFreeText } from "./free-text.js";
import { startDrawing } from "./drawing.js";
import { drawMinimap, minimapBounds, minimapLayout } from "./minimap.js";
import { timelineBounds } from "./timeline.js";
import { activeSkill, prerequisites } from "./skill-tree.js";
import { SelectionTransform } from "./selection-transform.js";
import { PathEditing } from "./path-editing.js";
import { $, $$, boundsOf, clamp, rectsIntersect } from "./utils.js";
import { state, getNode, commit, snapshot } from "./state.js";
import { renderNodes, bindNodeInteractions, updateNodeFrame } from "./nodes.js";
import { bindEdgeInteractions, renderEdges } from "./connections.js";
import { bindGroupInteractions, renderGroups, updateGroupBounds, visualBounds } from "./groups.js";
import { renderRulers, renderRulerTarget } from "./rulers.js";
import { renderAxes } from "./axes.js";
import { selectionBounds } from "./arrange.js";
import { ancestorGroups, getItem, isEffectivelyHidden, isEffectivelyLocked } from "./item-tree.js";
import { selectAndDrag } from "./item-drag.js";
import { addLinkedChild } from "./linked-child.js";

export { minimapBounds, minimapLayout };

export function visibleWorldBounds(view, rect) {
  return { x: -view.x / view.zoom, y: -view.y / view.zoom, w: rect.width / view.zoom, h: rect.height / view.zoom };
}

export class InfiniteCanvas {
  constructor({ onSelection, onCreate, onCapture, onEditNode, onContext }) {
    this.viewport = $("#viewport"); this.world = $("#world");
    this.nodesLayer = $("#nodes-layer"); this.edgesLayer = $("#edges-layer");
    this.groupsLayer = $("#groups-layer"); this.axesLayer = $("#axes-layer");
    this.ruler = $("#canvas-ruler");
    this.guidesLayer = $("#guides-layer");
    this.selectionBox = $("#selection-box"); this.captureBox = $("#capture-box");
    this.onSelection = onSelection; this.onCreate = onCreate; this.onCapture = onCapture; this.onEditNode = onEditNode; this.onContext = onContext;
    this.drawPanel = setupDrawPanel();
    this.paths = new PathEditing(this);
    this.selectionTransform = new SelectionTransform(this, $("#selection-transform"));
    this.preview = null; this.drag = null; this.longPress = null;
    this.liveFrame = null; this.minimapFrame = null;
    this.liveNodes = new Map(); this.liveGroups = new Set(); this.liveAxes = new Set();
    this.touchPoints = new Map(); this.pinch = null; this.touchGestureActive = false;
    this.lastTouchTap = null; this.suppressDoubleClickUntil = 0; this.wheelCommitTimer = null;
  }

  init() {
    bindNodeInteractions(this.nodesLayer, {
      addChild: (id) => {
        const child = addLinkedChild(id);
        if (child) { this.revealChild(child); this.refresh("linked-child"); }
      },
      transformCard: (event, node, handle) => this.selectionTransform.start(event, handle, node),
      setCancelStretch: action => { this.cancelStretch = action; },
      startConnection: (...args) => this.paths.start(...args),
      screenToWorld: (point) => this.screenToWorld(point), refreshSelection: () => this.refreshSelection(),
      refresh: (reason) => this.refresh(reason), editNode: (node) => this.onEditNode(node),
      beginLiveTransform: (nodes) => this.beginLiveTransform(nodes),
      queueLiveNodes: (nodes) => this.queueLiveNodes(nodes),
      queueLiveItem: (item, members) => this.queueLiveItem(item, members),
      finishLiveTransform: (reason) => this.finishLiveTransform(reason),
      shouldPan: (event) => this.shouldPan(event),
      isGesturing: () => this.isGesturing(),
    });
    bindEdgeInteractions(this.edgesLayer, () => this.refreshSelection(), (event) => this.shouldPan(event));
    bindGroupInteractions(this.groupsLayer, {
      screenToWorld: (point) => this.screenToWorld(point), refreshSelection: () => this.refreshSelection(),
      refresh: (reason) => this.refresh(reason), queueLiveItem: (item, members) => this.queueLiveItem(item, members),
      finishLiveTransform: (reason) => this.finishLiveTransform(reason), shouldPan: (event) => this.shouldPan(event),
      isGesturing: () => this.isGesturing(),
    });
    this.viewport.addEventListener("pointerdown", (event) => this.trackTouchStart(event), true);
    this.viewport.addEventListener("pointerdown", event => {
      if (!["draw","free-text"].includes(state.tool) || event.button !== 0 || this.shouldPan(event) || !event.isPrimary) return;
      if (event.target.closest(".create-fab,.zoom-controls,#path-tools,.minimap,#canvas-ruler,#finish-drawing,.free-text-editor")) return;
      event.preventDefault(); event.stopImmediatePropagation();
      if (state.tool === "free-text") editFreeText(this, this.screenToWorld({ x:event.clientX, y:event.clientY }));
      else startDrawing(event, this, this.drawPanel.shape, this.drawPanel.smoothing);
    }, true);
    this.viewport.addEventListener("pointermove", (event) => this.trackTouchMove(event), true);
    this.viewport.addEventListener("pointerup", (event) => this.trackTouchEnd(event), true);
    this.viewport.addEventListener("pointercancel", (event) => this.trackTouchEnd(event, true), true);
    this.viewport.addEventListener("pointerdown", (event) => this.pointerDown(event));
    this.viewport.addEventListener("wheel", (event) => this.wheel(event), { passive: false });
    this.viewport.addEventListener("dblclick", (event) => this.doubleClick(event));
    this.bindContextMenu();
    this.viewport.addEventListener("pointercancel", () => this.cancelDrag());
    this.bindMinimap();
    new ResizeObserver(() => this.queueMinimapUpdate()).observe(this.viewport);
    this.applyTransform(); this.refresh("init");
  }

  screenToWorld(point) {
    const rect = this.viewport.getBoundingClientRect(); const view = state.board.viewport;
    return { x: (point.x - rect.left - view.x) / view.zoom, y: (point.y - rect.top - view.y) / view.zoom };
  }
  worldToScreen(point) {
    const rect = this.viewport.getBoundingClientRect(); const view = state.board.viewport;
    return { x: rect.left + view.x + point.x * view.zoom, y: rect.top + view.y + point.y * view.zoom };
  }
  applyTransform() {
    const view = state.board.viewport;
    this.world.style.setProperty("--inverse-zoom", 1 / view.zoom);
    this.world.style.transform = `translate(${view.x}px, ${view.y}px) scale(${view.zoom})`;
    $("#zoom-value").textContent = `${Math.round(view.zoom * 100)}%`;
    this.queueMinimapUpdate();
  }
  renderVisibleNodes(force = false) {
    const visible = visibleWorldBounds(state.board.viewport, this.viewport.getBoundingClientRect());
    const region = this.nodeRegion;
    const margin = 180 / state.board.viewport.zoom;
    if (!force && region && margin >= region.margin / 2 && margin <= region.margin * 2 &&
        visible.x >= region.x + margin / 4 && visible.y >= region.y + margin / 4 &&
        visible.x + visible.w <= region.x + region.w - margin / 4 &&
        visible.y + visible.h <= region.y + region.h - margin / 4) return;
    this.nodeRegion = { x: visible.x - margin, y: visible.y - margin,
      w: visible.w + 2 * margin, h: visible.h + 2 * margin, margin };
    renderNodes(this.nodesLayer, this.nodeRegion);
    this.paintTrace();
  }

  async refresh(reason = "render") {
    if (["history","board","restore"].includes(reason)) { this.cancelDrawing?.(); this.finishText?.(false); }
    this.setRulerTarget(null);
    if (reason === "history") this.applyTransform();
    this.world.classList.toggle("multi-selection", state.selected.size > 1);
    this.paths.sync();
    this.trace = activeSkill() ? prerequisites(activeSkill()) : null;
    this.world.classList.toggle("tracing", Boolean(this.trace));
    if (reason !== "selection") [...state.board.groups].sort((a, b) => ancestorGroups(b.parentId).length - ancestorGroups(a.parentId).length).forEach((group) => updateGroupBounds(group.id));
    this.selectionTransform.sync();
    if (reason === "selection") {
      this.syncSelection();
      this.paintEdges();
      this.paintTrace();
      this.onSelection?.(reason);
      return;
    }
    renderGroups(this.groupsLayer); renderAxes(this.axesLayer); this.paintEdges();
    this.paintRulers();
    this.minimapCache = null;
    this.renderVisibleNodes(true); this.world.classList.toggle("connect-mode", state.tool === "connect");
    this.queueMinimapUpdate(); if (!["inspector-live", "transform-live"].includes(reason)) this.onSelection?.(reason);
  }
  paintEdges() {
    const geometry = renderEdges(this.edgesLayer, this.preview);
    const edge = this.paths.selectedEdge();
    this.paths.waypoints.sync(geometry && edge && !edge.locked && !this.paths.cancel ? edge : null, geometry);
  }
  renderWaypointPreview(edge, points) {
    renderEdges(this.edgesLayer, null, { ...edge, waypoints: points });
    this.paintTrace();
  }
  paintTrace() {
    if (!this.trace && !this.wasTracing) return;
    for (const element of this.nodesLayer.children) element.classList.toggle("in-trace", Boolean(this.trace?.nodes.has(element.dataset.id)));
    for (const element of this.edgesLayer.querySelectorAll("[data-edge]")) element.classList.toggle("in-trace", Boolean(this.trace?.edges.has(element.dataset.edge)));
    this.wasTracing = Boolean(this.trace);
  }
  refreshSelection() { this.refresh("selection"); }

  syncSelection() {
    this.nodesLayer.querySelectorAll(".board-node").forEach((element) => element.classList.toggle("selected", state.selected.has(element.dataset.id)));
    this.groupsLayer.querySelectorAll(".group-box").forEach((element) => element.classList.toggle("selected", state.selected.has(element.dataset.id)));
    this.axesLayer.querySelectorAll(".axis").forEach((element) => element.classList.toggle("selected", state.selected.has(element.dataset.id)));
  }

  showGuides(guides = []) {
    if (!this.guidesLayer) return;
    this.guidesLayer.innerHTML = guides.map((guide) => `<i class="alignment-guide ${guide.axis} ${guide.kind || "item"}" style="${guide.axis === "x" ? "left" : "top"}:${guide.value}px"></i>`).join("");
  }

  beginLiveTransform(nodes = []) {
    const moving = new Set(nodes.map(node => node.id));
    for (const element of this.nodesLayer.children) {
      if (moving.has(element.dataset.id)) element.classList.add("is-dragging");
    }
  }

  queueLiveNodes(nodes = []) {
    nodes.forEach((node) => {
      this.liveNodes.set(node.id, node);
      if (node.groupId) { this.liveGroups.add(node.groupId); ancestorGroups(node.groupId).forEach((group) => this.liveGroups.add(group.id)); }
    });
    this.queueLiveFrame();
  }

  queueLiveItem(item, members = []) {
    if (state.board.groups.includes(item)) { this.liveGroups.add(item.id); ancestorGroups(item.parentId).forEach((group) => this.liveGroups.add(group.id)); }
    if (state.board.axes.includes(item)) this.liveAxes.add(item.id);
    members.forEach((node) => this.liveNodes.set(node.id, node));
    this.queueLiveFrame();
  }

  queueLiveFrame() {
    if (this.liveFrame) return;
    this.liveFrame = requestAnimationFrame(() => this.flushLiveFrame());
  }

  flushLiveFrame() {
    this.liveFrame = null;
    for (const element of this.nodesLayer.children) {
      const node = this.liveNodes.get(element.dataset.id);
      if (node) updateNodeFrame(element, node);
    }
    [...this.liveGroups].sort((a, b) => ancestorGroups(b).length - ancestorGroups(a).length).forEach((id) => {
      updateGroupBounds(id);
      const group = state.board.groups.find((item) => item.id === id);
      const element = this.groupsLayer.querySelector(`[data-id="${id}"]`);
      if (group && element) Object.assign(element.style, { left: `${group.x}px`, top: `${group.y}px`, width: `${group.w}px`, height: `${group.collapsed ? 1 : group.h}px`, transform: `rotate(${group.rotation || 0}deg)` });
    });
    this.liveAxes.forEach((id) => {
      const axis = state.board.axes.find((item) => item.id === id);
      const element = this.axesLayer.querySelector(`[data-id="${id}"]`);
      if (axis && element) Object.assign(element.style, { left: `${axis.x}px`, top: `${axis.y}px` });
    });
    if (this.liveAxes.size) this.paintRulers();
    else if (this.rulerTarget) renderRulerTarget(state.board, this.viewport, this.rulerTarget);
    if (this.liveNodes.size) { this.paintEdges(); this.paintTrace(); }
    if (this.liveGroups.size || this.liveNodes.size) this.selectionTransform.sync();
    this.liveNodes.clear(); this.liveGroups.clear(); this.liveAxes.clear();
  }

  finishLiveTransform(reason) {
    if (this.liveFrame) { cancelAnimationFrame(this.liveFrame); this.liveFrame = null; }
    this.flushLiveFrame();
    this.nodesLayer.querySelectorAll(".is-dragging").forEach((element) => element.classList.remove("is-dragging"));
    this.refresh(reason);
  }

  setTool(tool) {
    this.cancelDrawing?.();
    this.drawPanel.show(tool === "draw" && (state.tool !== "draw" || $("#drawing-options").hidden));
    this.world.classList.toggle("drawing-mode", tool === "draw");
    this.viewport.classList.toggle("type-mode", tool === "free-text");
    state.tool = tool; $$(".tool").forEach((button) => button.classList.toggle("active", button.dataset.tool === tool));
    this.world.classList.toggle("connect-mode", tool === "connect");
    this.world.classList.toggle("multi-mode", tool === "multi");
    this.selectionTransform.sync();
    this.updateCursor();
  }

  bindContextMenu() {
    // Windows and Linux can deliver contextmenu on opposite sides of pointerup.
    // Keep the original target until both a stationary release and native cancellation.
    document.addEventListener("pointerdown", event => {
      this.contextPress = event.button === 2 && this.viewport.contains(event.target)
        ? { down: event, released: false, claimed: false } : null;
    }, true);
    document.addEventListener("keydown", event => {
      if (event.key !== "ContextMenu" && !(event.shiftKey && event.key === "F10")) return;
      this.contextPress = null;
      if (event.target === this.ruler) {
        event.preventDefault();
        const rect = this.ruler.getBoundingClientRect();
        this.openContext({ target: this.ruler, clientX: rect.left + rect.width / 2, clientY: rect.top + rect.height / 2 });
      }
    }, true);
    window.addEventListener("contextmenu", event => {
      const press = this.contextPress;
      const onCanvas = this.viewport.contains(event.target);
      if (!press && !onCanvas && !event.target.closest?.(".context-menu")) return;
      event.preventDefault();
      if (!event.defaultPrevented) return;
      if (press) {
        press.claimed = true;
        this.openReleasedContext(press);
      } else if (onCanvas && (!event.ctrlKey || this.ruler.contains(event.target))) {
        this.openContext(event);
      }
    }, { capture: true, passive: false });
  }

  openReleasedContext(press) {
    if (!press.down || !press.released || !press.claimed) return;
    const event = press.down;
    press.down = null;
    this.openContext(event);
  }

  openContext(event) {
    this.cancelLongPress();
    const target = this.contextTarget(event.target) || { type: "canvas" };
    const screen = { x: event.clientX, y: event.clientY };
    this.onContext?.({ ...target, ...screen, point: this.screenToWorld(screen) });
  }

  pointerDown(event) {
    if (![0, 1, 2].includes(event.button)) return;
    if (event.target.closest(".create-fab,.zoom-controls,#path-tools,.minimap,#finish-drawing,.free-text-editor")) return;
    if (this.isGesturing() || this.cancelItemDrag || this.cancelPan || this.cancelMarquee || this.selectionTransform.cancel) return;
    if (this.shouldPan(event)) return this.startPan(event);
    if (event.target.closest(".move-branch")) {
      const node = getNode(event.target.closest(".board-node").dataset.id);
      return selectAndDrag(event, node, this, true);
    }
    const interactive = event.target.closest(".board-node,.anchor,.edge-hit,.group-box,.axis,.create-fab,.zoom-controls,.minimap,#canvas-ruler");
    if (interactive && event.pointerType === "touch") {
      const target = this.contextTarget(interactive);
      if (target) this.startLongPress(event, () => this.onContext?.({ ...target, x: event.clientX, y: event.clientY, point: this.screenToWorld({ x: event.clientX, y: event.clientY }) }));
    }
    const itemElement = event.target.closest(".board-node,.group-box,.axis");
    if (itemElement?.matches(".group-box") && event.target === itemElement && event.pointerType !== "touch" && !state.selected.has(itemElement.dataset.id)) {
      const box = itemElement.getBoundingClientRect();
      const inset = Math.min(event.clientX - box.left, box.right - event.clientX, event.clientY - box.top, box.bottom - event.clientY);
      if (inset > 5 && !event.ctrlKey && !event.metaKey && !event.shiftKey && state.tool === "select")
        return this.startSelection(event, itemElement.dataset.id);
    }
    if (itemElement) {
      const item = getItem(itemElement.dataset.id);
      if (isEffectivelyLocked(item) && state.tool === "select" && event.pointerType !== "touch") return this.startSelection(event);
      const selectedFrame = !event.ctrlKey && !event.metaKey && !event.shiftKey && state.tool === "select" &&
        ancestorGroups(item.groupId || item.parentId).find(frame => state.selected.has(frame.id));
      return selectAndDrag(event, selectedFrame || item, this);
    }
    if (interactive) return;
    if (state.tool === "capture") return this.startCapture(event);
    const wantsMarquee = event.pointerType !== "touch" || state.tool === "multi" || event.shiftKey || event.ctrlKey || event.metaKey;
    if (event.pointerType === "touch") this.startLongPress(event, () => this.openContext(event));
    if (wantsMarquee) return this.startSelection(event);
    this.startPan(event, { clearOnClick: true });
  }

  shouldPan(event) { return this.isGesturing() || state.tool === "hand" || event.button === 1 || event.button === 2 || this.spaceDown; }

  startPan(event, { clearOnClick = false } = {}) {
    event.preventDefault();
    const contextPress = event.button === 2 ? this.contextPress : null;
    const controller = new AbortController();
    const options = { signal: controller.signal };
    const view = state.board.viewport; const origin = { x: view.x, y: view.y, cx: event.clientX, cy: event.clientY }; let moved = false;
    this.viewport.style.cursor = "grabbing";
    const move = (e) => {
      if (e.pointerId !== event.pointerId || this.isGesturing()) return;
      const dx = e.clientX - origin.cx; const dy = e.clientY - origin.cy;
      if (!moved && Math.hypot(dx, dy) < 3) return;
      moved = true; this.cancelLongPress(); view.x = origin.x + dx; view.y = origin.y + dy; this.applyTransform();
    };
    const up = (e) => {
      if (e.pointerId !== event.pointerId) return;
      controller.abort();
      this.cancelPan = null;
      this.updateCursor();
      if (moved) commit("viewport", false);
      else if (e.type === "pointerup" && !this.isGesturing()) {
        if (contextPress && this.contextPress === contextPress) {
          contextPress.released = true;
          this.openReleasedContext(contextPress);
        } else if (clearOnClick) { state.selected.clear(); state.selectedEdge = null; this.refreshSelection(); }
      }
      this.cancelLongPress();
    };
    document.addEventListener("pointermove", move, options);
    document.addEventListener("pointerup", up, options);
    document.addEventListener("pointercancel", up, options);
    this.cancelPan = () => up({ pointerId: event.pointerId });
    window.addEventListener("blur", this.cancelPan, options);
  }

  startSelection(event, clickFrame = null) {
    event.preventDefault();
    const controller = new AbortController();
    const options = { signal: controller.signal };
    const start = { x: event.clientX, y: event.clientY }; let moved = false;
    const toggle = event.ctrlKey || event.metaKey || state.tool === "multi"; const additive = event.shiftKey;
    const initial = new Set(state.selected);
    const initialEdge = state.selectedEdge;
    const move = (e) => {
      if (e.pointerId !== event.pointerId || this.isGesturing()) return;
      if (!moved && Math.hypot(e.clientX - start.x, e.clientY - start.y) < 4) return;
      moved = true; this.cancelLongPress();
      const rect = { x: Math.min(start.x, e.clientX), y: Math.min(start.y, e.clientY), w: Math.abs(e.clientX - start.x), h: Math.abs(e.clientY - start.y) };
      Object.assign(this.selectionBox.style, { left: `${rect.x - this.viewport.getBoundingClientRect().left}px`, top: `${rect.y - this.viewport.getBoundingClientRect().top}px`, width: `${rect.w}px`, height: `${rect.h}px` });
      this.selectionBox.classList.remove("hidden");
      const a = this.screenToWorld({ x: rect.x, y: rect.y }); const b = this.screenToWorld({ x: rect.x + rect.w, y: rect.y + rect.h });
      const selectionRect = { x: a.x, y: a.y, w: b.x - a.x, h: b.y - a.y };
      const axes = state.board.axes.map((axis) => ({ ...axis, w: axis.orientation === "x" ? axis.length : 12, h: axis.orientation === "y" ? axis.length : 12 }));
      const hits = [...state.board.nodes, ...state.board.groups, ...axes].filter(item => {
        if (isEffectivelyHidden(item) || isEffectivelyLocked(item)) return false;
        const box = item.rotation ? visualBounds(item) : item;
        if (state.board.groups.includes(item)) return box.x >= a.x && box.y >= a.y && box.x + box.w <= b.x && box.y + box.h <= b.y;
        return rectsIntersect(box, selectionRect);
      }).map(item => item.id);
      state.selectedEdge = null;
      state.selected = new Set(initial);
      if (!toggle && !additive) state.selected.clear();
      hits.forEach((id) => { if (toggle && initial.has(id)) state.selected.delete(id); else state.selected.add(id); });
      this.selectionTransform.paint(null);
      this.syncSelection();
    };
    const finish = (cancelled) => {
      controller.abort();
      this.cancelMarquee = null;
      if (cancelled) { state.selected = initial; state.selectedEdge = initialEdge; }
      else if (!moved && !event.ctrlKey && !event.metaKey && !event.shiftKey) {
        state.selected = new Set(clickFrame ? [clickFrame] : []);
        state.selectedEdge = null;
      }
      this.selectionBox.classList.add("hidden");
      this.cancelLongPress();
      this.refreshSelection();
    };
    this.cancelMarquee = () => finish(true);
    document.addEventListener("pointermove", move, options);
    document.addEventListener("pointerup", e => { if (e.pointerId === event.pointerId) finish(false); }, options);
    document.addEventListener("pointercancel", e => { if (e.pointerId === event.pointerId) finish(true); }, options);
    window.addEventListener("blur", this.cancelMarquee, options);
    document.addEventListener("keydown", e => {
      if (e.key === "Escape") { e.stopImmediatePropagation(); finish(true); }
    }, { ...options, capture: true });
  }

  revealChild(child) {
    const rect = this.viewport.getBoundingClientRect();
    const inspector = document.querySelector("#inspector").getBoundingClientRect();
    const right = (inspector.width ? inspector.left : rect.right) - 20;
    const topLeft = this.worldToScreen(child);
    const view = state.board.viewport;
    const left = rect.left + 66;
    const top = rect.top + 32;
    const dx = Math.max(left - topLeft.x, Math.min(0, right - topLeft.x - child.w * view.zoom));
    const dy = Math.max(top - topLeft.y, Math.min(0, rect.bottom - 60 - topLeft.y - child.h * view.zoom));
    if (dx || dy) { view.x += dx; view.y += dy; this.applyTransform(); commit("viewport", false); }
  }

  setConnectionSnap(target) {
    this.nodesLayer.querySelectorAll(".connection-target,.snap-target").forEach((element) => element.classList.remove("connection-target", "snap-target"));
    this.connectionSnap = target;
    if (!target) return;
    const node = this.nodesLayer.querySelector(`[data-id="${target.nodeId}"]`); node?.classList.add("connection-target");
    if (!target.snapped) return;
    const side = target.anchor;
    const corners = { n: ["nw","ne"], s: ["sw","se"], e: ["ne","se"], w: ["nw","sw"] };
    const selector = target.offset === .5 ? `[data-anchor="${side}"]` : `[data-corner="${corners[side][target.offset]}"]`;
    node?.querySelector(selector)?.classList.add("snap-target");
  }

  startCapture(event) {
    const start = { x: event.clientX, y: event.clientY }; const viewportTop = this.viewport.getBoundingClientRect().top;
    const move = (e) => {
      if (e.pointerId !== event.pointerId || this.isGesturing()) return;
      const rect = { x: Math.min(start.x, e.clientX), y: Math.min(start.y, e.clientY), w: Math.abs(e.clientX - start.x), h: Math.abs(e.clientY - start.y) };
      Object.assign(this.captureBox.style, { left: `${rect.x}px`, top: `${rect.y - viewportTop}px`, width: `${rect.w}px`, height: `${rect.h}px` }); this.captureBox.classList.remove("hidden");
    };
    const up = (e) => { if (e.pointerId !== event.pointerId) return; document.removeEventListener("pointermove", move); document.removeEventListener("pointerup", up); this.captureBox.classList.add("hidden"); const a = this.screenToWorld(start); const b = this.screenToWorld({ x: e.clientX, y: e.clientY }); this.onCapture({ x: Math.min(a.x, b.x), y: Math.min(a.y, b.y), w: Math.abs(b.x - a.x), h: Math.abs(b.y - a.y) }); this.setTool("select"); };
    document.addEventListener("pointermove", move); document.addEventListener("pointerup", up);
  }

  wheel(event) {
    event.preventDefault();
    const view = state.board.viewport;
    const unit = event.deltaMode === WheelEvent.DOM_DELTA_LINE ? 18 : event.deltaMode === WheelEvent.DOM_DELTA_PAGE ? this.viewport.clientHeight : 1;
    const deltaX = event.deltaX * unit; const deltaY = event.deltaY * unit;
    if (!event.ctrlKey && !event.metaKey) {
      const horizontal = event.shiftKey && !deltaX ? deltaY : deltaX;
      view.x -= horizontal; view.y -= event.shiftKey ? 0 : deltaY; this.applyTransform(); this.scheduleViewportCommit(); return;
    }
    const point = this.screenToWorld({ x: event.clientX, y: event.clientY });
    const next = clamp(view.zoom * Math.exp(-deltaY * .0014), .12, 4);
    const rect = this.viewport.getBoundingClientRect(); view.x = event.clientX - rect.left - point.x * next; view.y = event.clientY - rect.top - point.y * next; view.zoom = next; this.applyTransform(); this.scheduleViewportCommit();
  }
  scheduleViewportCommit() {
    const board = state.board;
    clearTimeout(this.wheelCommitTimer);
    this.wheelCommitTimer = setTimeout(() => { if (state.board === board) commit("viewport", false); }, 180);
  }
  zoomBy(factor) { const rect = this.viewport.getBoundingClientRect(); const center = { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 }; const point = this.screenToWorld(center); const view = state.board.viewport; view.zoom = clamp(view.zoom * factor, .12, 4); view.x = rect.width / 2 - point.x * view.zoom; view.y = rect.height / 2 - point.y * view.zoom; this.applyTransform(); commit("viewport", false); }
  resetZoom() { state.board.viewport.zoom = 1; this.applyTransform(); commit("viewport", false); }
  fitBoard() { const axes = state.board.axes.filter((item) => !isEffectivelyHidden(item)).map((axis) => axis.mode === "date" ? timelineBounds(axis, state.board.nodes) : ({ ...axis, w: axis.orientation === "x" ? axis.length : 145, h: axis.orientation === "y" ? axis.length : 68 })); const items = [...state.board.nodes, ...state.board.groups].filter((item) => !isEffectivelyHidden(item)).map(visualBounds).concat(axes); const bounds = boundsOf(items, 90); const rect = this.viewport.getBoundingClientRect(); const zoom = clamp(Math.min(rect.width / bounds.w, rect.height / bounds.h), .12, 1.5); state.board.viewport = { zoom, x: (rect.width - bounds.w * zoom) / 2 - bounds.x * zoom, y: (rect.height - bounds.h * zoom) / 2 - bounds.y * zoom }; this.applyTransform(); commit("viewport", false); }
  zoomToBounds(bounds, maxZoom = 1.6) { if (!bounds) return false; const rect = this.viewport.getBoundingClientRect(); const zoom = clamp(Math.min(rect.width / Math.max(1, bounds.w), rect.height / Math.max(1, bounds.h)), .12, maxZoom); state.board.viewport = { zoom, x: (rect.width - bounds.w * zoom) / 2 - bounds.x * zoom, y: (rect.height - bounds.h * zoom) / 2 - bounds.y * zoom }; this.applyTransform(); commit("viewport", false); return true; }
  zoomToSelection() { return this.zoomToBounds(selectionBounds()); }
  focusItem(kind, id) {
    let item = kind === "node" ? state.board.nodes.find((entry) => entry.id === id) : kind === "group" ? state.board.groups.find((entry) => entry.id === id) : state.board.axes.find((entry) => entry.id === id);
    if (kind === "edge") {
      const edge = state.board.edges.find((entry) => entry.id === id); const from = edge && state.board.nodes.find((entry) => entry.id === edge.from); const to = edge && state.board.nodes.find((entry) => entry.id === edge.to);
      if (from && to) item = boundsOf([from, to], 30);
      state.selected.clear(); state.selectedEdge = edge?.id || null;
    } else {
      state.selected.clear(); if (item) state.selected.add(item.id); state.selectedEdge = null;
    }
    if (!item) return false;
    const width = item.w || (item.orientation === "x" ? item.length : 145); const height = item.h || (item.orientation === "y" ? item.length : 68);
    const rect = this.viewport.getBoundingClientRect(); const view = state.board.viewport; view.zoom = clamp(view.zoom, .65, 1.4);
    view.x = rect.width / 2 - (item.x + width / 2) * view.zoom; view.y = rect.height / 2 - (item.y + height / 2) * view.zoom;
    this.applyTransform(); commit("viewport", false); this.refreshSelection(); return true;
  }
  doubleClick(event) { if (state.tool === "draw" || event.target.closest(".free-text-editor,#finish-drawing,#canvas-ruler") || Date.now() < this.suppressDoubleClickUntil) return; if (!event.target.closest(".board-node,.group-box,.axis,#path-tools,.path-handles,[data-edge]")) this.onCreate(this.screenToWorld({ x: event.clientX, y: event.clientY })); }
  contextTarget(target) {
    if (this.ruler.contains(target)) return { type: "ruler" };
    const node = target.closest?.(".board-node"); if (node) return { type: "node", id: node.dataset.id };
    const group = target.closest?.(".group-box"); if (group) return { type: "group", id: group.dataset.id };
    const axis = target.closest?.(".axis"); if (axis) return { type: "axis", id: axis.dataset.id };
    const edge = target.closest?.("[data-edge]"); if (edge) return { type: "edge", id: edge.dataset.edge };
    return null;
  }
  startLongPress(event, action) { this.cancelLongPress(); this.longPress = setTimeout(() => { this.longPress = null; navigator.vibrate?.(18); action(); }, 560); }
  cancelLongPress() { clearTimeout(this.longPress); this.longPress = null; }
  cancelDrag() { this.cancelLongPress(); this.selectionBox.classList.add("hidden"); this.captureBox.classList.add("hidden"); }
  updateCursor() {
    this.viewport.style.cursor = this.spaceDown || state.tool === "hand" ? "grab" : ["capture", "multi", "connect", "draw"].includes(state.tool) ? "crosshair" : "default";
  }
  setSpace(value) { this.spaceDown = value; this.updateCursor(); }
  viewportCenter() { const rect = this.viewport.getBoundingClientRect(); return this.screenToWorld({ x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 }); }

  trackTouchStart(event) {
    if (event.pointerType !== "touch" || event.target.closest("#path-tools,.add-child,#finish-drawing,.free-text-editor")) return;
    this.touchPoints.set(event.pointerId, { x: event.clientX, y: event.clientY, startX: event.clientX, startY: event.clientY, startedAt: Date.now(), target: this.contextTarget(event.target) });
    if (this.touchPoints.size !== 2) return;
    this.cancelDrawing?.();
    this.paths.cancel?.();
    this.paths.waypoints.cancel?.();
    this.cancelStretch?.();
    this.cancelMarquee?.();
    this.cancelPan?.();
    this.selectionTransform.cancel?.();
    this.cancelItemDrag?.();
    this.cancelLongPress(); this.touchGestureActive = true;
    const [a, b] = [...this.touchPoints.values()];
    const midpoint = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
    this.pinch = { distance: Math.max(1, Math.hypot(b.x - a.x, b.y - a.y)), zoom: state.board.viewport.zoom, world: this.screenToWorld(midpoint) };
  }

  trackTouchMove(event) {
    const point = this.touchPoints.get(event.pointerId); if (!point) return;
    point.x = event.clientX; point.y = event.clientY;
    if (Math.hypot(point.x - point.startX, point.y - point.startY) > 8) this.cancelLongPress();
    if (!this.pinch || this.touchPoints.size < 2) return;
    event.preventDefault();
    const [a, b] = [...this.touchPoints.values()];
    const midpoint = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
    const distance = Math.max(1, Math.hypot(b.x - a.x, b.y - a.y));
    const zoom = clamp(this.pinch.zoom * distance / this.pinch.distance, .12, 4);
    const rect = this.viewport.getBoundingClientRect();
    state.board.viewport.zoom = zoom;
    state.board.viewport.x = midpoint.x - rect.left - this.pinch.world.x * zoom;
    state.board.viewport.y = midpoint.y - rect.top - this.pinch.world.y * zoom;
    this.applyTransform();
  }

  trackTouchEnd(event, cancelled = false) {
    const point = this.touchPoints.get(event.pointerId); if (!point) return;
    const wasPinching = Boolean(this.pinch) || this.touchGestureActive && this.touchPoints.size > 1;
    this.touchPoints.delete(event.pointerId); this.cancelLongPress();
    if (this.pinch && this.touchPoints.size < 2) { this.pinch = null; commit("viewport", false); }
    if (!this.touchPoints.size) this.touchGestureActive = false;
    const distance = Math.hypot(event.clientX - point.startX, event.clientY - point.startY);
    if (!cancelled && !wasPinching && distance < 10 && Date.now() - point.startedAt < 360) this.handleTouchTap(event, point.target);
  }

  handleTouchTap(event, target) {
    if (state.tool === "multi" || state.tool === "draw" || event.target.closest(".path-handles,.anchor,.node-transform-handle")) return;
    const key = target ? `${target.type}:${target.id}` : "canvas"; const now = Date.now();
    const repeated = this.lastTouchTap && this.lastTouchTap.key === key && now - this.lastTouchTap.at < 320 && Math.hypot(event.clientX - this.lastTouchTap.x, event.clientY - this.lastTouchTap.y) < 28;
    this.lastTouchTap = { key, at: now, x: event.clientX, y: event.clientY };
    if (!repeated) return;
    this.lastTouchTap = null; this.suppressDoubleClickUntil = now + 500; navigator.vibrate?.(10);
    if (target?.type === "node") { const node = state.board.nodes.find((item) => item.id === target.id); if (node && !isEffectivelyLocked(node) && node.type !== "image") this.onEditNode?.(node); return; }
    if (!target) this.onCreate(this.screenToWorld({ x: event.clientX, y: event.clientY }));
  }

  isGesturing() { return this.touchGestureActive; }

  setRulerTarget(item, brief = false) {
    if (!item && !this.rulerTarget) return;
    clearTimeout(this.rulerTargetTimer);
    this.rulerTarget = item;
    if (!item || brief) renderRulerTarget(state.board, this.viewport, item);
    if (brief) this.rulerTargetTimer = setTimeout(() => this.setRulerTarget(null), 650);
  }

  paintRulers() {
    renderRulers(state.board, this.ruler, this.axesLayer, this.viewport);
    if (this.rulerTarget) renderRulerTarget(state.board, this.viewport, this.rulerTarget);
  }

  queueMinimapUpdate() {
    if (this.minimapFrame) return;
    this.minimapFrame = requestAnimationFrame(() => { this.minimapFrame = null; this.paintRulers(); this.renderVisibleNodes(); this.updateMinimap(); });
  }

  minimapItems() {
    const axes = state.board.axes.filter((axis) => !isEffectivelyHidden(axis)).map((axis) => ({
      ...axis,
      w: axis.orientation === "x" ? axis.length : 1,
      h: axis.orientation === "y" ? axis.length : 1,
      ...(axis.mode === "date" ? timelineBounds(axis, state.board.nodes) : {}),
      minimapType: "axis",
    }));
    return [
      ...state.board.groups.filter((item) => !isEffectivelyHidden(item)).map((item) => ({ ...visualBounds(item), minimapType: "group" })),
      ...state.board.nodes.filter((item) => !isEffectivelyHidden(item)).map((item) => ({ ...visualBounds(item), minimapType: "node" })),
      ...axes,
    ];
  }

  updateMinimap() {
    const map = $("#minimap"); if (!map) return;
    const rect = this.viewport.getBoundingClientRect(); const visible = visibleWorldBounds(state.board.viewport, rect);
    if (!this.minimapCache) {
      const items = this.minimapItems();
      this.minimapCache = { items, extent: items.length ? [boundsOf(items)] : [] };
    }
    const cache = this.minimapCache;
    const bounds = minimapBounds(cache.extent, visible);
    const width = map.clientWidth || 142, height = map.clientHeight || 86;
    const layout = minimapLayout(bounds, width, height);
    this.minimapGeometry = { bounds, layout };
    const geometryKey = [bounds.x, bounds.y, bounds.w, bounds.h, width, height].join(",");
    if (cache.drawn !== geometryKey) {
      drawMinimap(map, cache.items, bounds, layout, width, height);
      cache.drawn = geometryKey;
    }
    this.placeMinimapItem($("#minimap-window"), visible, bounds, layout);
  }

  placeMinimapItem(element, item, bounds, layout) {
    const x = layout.x + (item.x - bounds.x) * layout.scale;
    const y = layout.y + (item.y - bounds.y) * layout.scale;
    Object.assign(element.style, {
      left: `${x}px`, top: `${y}px`,
      width: `${Math.max(2, item.w * layout.scale)}px`,
      height: `${Math.max(2, item.h * layout.scale)}px`,
    });
  }

  minimapPoint(event, geometry = this.minimapGeometry) {
    const map = $("#minimap"); if (!map || !geometry) return null;
    const rect = map.getBoundingClientRect();
    return { x: geometry.bounds.x + (event.clientX - rect.left - geometry.layout.x) / geometry.layout.scale, y: geometry.bounds.y + (event.clientY - rect.top - geometry.layout.y) / geometry.layout.scale };
  }

  centerOnWorld(point) {
    if (!point) return; const rect = this.viewport.getBoundingClientRect(); const view = state.board.viewport;
    view.x = rect.width / 2 - point.x * view.zoom; view.y = rect.height / 2 - point.y * view.zoom; this.applyTransform();
  }

  bindMinimap() {
    const map = $("#minimap"); if (!map) return;
    map.addEventListener("pointerdown", (event) => {
      event.preventDefault(); event.stopPropagation(); map.setPointerCapture?.(event.pointerId); const geometry = this.minimapGeometry; this.centerOnWorld(this.minimapPoint(event, geometry));
      const move = (moveEvent) => { if (moveEvent.pointerId === event.pointerId) this.centerOnWorld(this.minimapPoint(moveEvent, geometry)); };
      const up = (upEvent) => { if (upEvent.pointerId !== event.pointerId) return; map.removeEventListener("pointermove", move); map.removeEventListener("pointerup", up); commit("viewport", false); };
      map.addEventListener("pointermove", move); map.addEventListener("pointerup", up);
    });
  }
}
