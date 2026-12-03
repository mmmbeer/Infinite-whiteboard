import { internalWaypoints } from "./waypoint-data.js";
import { boundsOf } from "./utils.js";
import { rotate } from "./path-geometry.js";
import { positionBoundNode } from "./axis-bindings.js";
import { laneLayout } from "./timeline.js";
import { visualBounds } from "./groups.js";
import { ancestorGroups, groupContents, isEffectivelyLocked, topLevelSelection } from "./item-tree.js";
import { state, snapshot, commit } from "./state.js";

export function transformSelection() {
  const top = topLevelSelection();
  const frames = new Set(state.board.groups);
  if (!top.length || (top.length === 1 && !frames.has(top[0]))) return null;
  const items = new Set(top);
  for (const item of top.filter(item => frames.has(item))) {
    const contents = groupContents(item.id);
    for (const child of [...contents.groups, ...contents.nodes]) items.add(child);
  }
  if ([...items].some(item => isEffectivelyLocked(item) || item.axisBinding || item.orientation)) return null;
  if (top.some(item => item.collapsed)) return null;
  const single = top.length === 1 ? top[0] : null;
  const box = single ? { x: single.x, y: single.y, w: single.w, h: single.h, rotation: single.rotation || 0 }
    : { ...boundsOf(top.map(visualBounds)), rotation: 0 };
  return { items, box };
}

const center = box => ({ x: box.x + box.w / 2, y: box.y + box.h / 2 });

function geometry(item) {
  const { x, y, w, h, rotation = 0 } = item;
  return { x, y, w, h, rotation };
}

export function transformBox(box, pivot, scale, degrees) {
  const c = center(box);
  const delta = rotate((c.x - pivot.x) * scale, (c.y - pivot.y) * scale, degrees);
  const w = box.w * scale, h = box.h * scale;
  return { x: pivot.x + delta.x - w / 2, y: pivot.y + delta.y - h / 2, w, h, rotation: box.rotation + degrees };
}

// Work in card coordinates so the opposite corner stays fixed at any rotation.
function resizeCard(box, handle, delta, keepRatio, axis, lanes) {
  const sx = handle.includes("w") ? -1 : 1, sy = handle.includes("n") ? -1 : 1;
  const local = rotate(delta.x, delta.y, -box.rotation);
  const minW = Math.min(box.w, box.type === "image" ? 90 : 40);
  const minH = Math.min(box.h, box.type === "image" ? 80 : 40);
  let w = Math.max(minW, box.w + sx * local.x), h = Math.max(minH, box.h + sy * local.y);
  const range = axis?.mode === "date" && box.axisBinding.endDate;
  if (range) {
    if (axis.orientation === "x") w = box.w;
    else h = box.h;
  } else if (keepRatio) {
    const scale = Math.max(minW / box.w, minH / box.h, (w * box.w + h * box.h) / (box.w ** 2 + box.h ** 2));
    w = box.w * scale; h = box.h * scale;
  }
  const shift = rotate(sx * (w - box.w) / 2, sy * (h - box.h) / 2, box.rotation);
  const next = { w, h, x: box.x + (box.w - w) / 2 + shift.x, y: box.y + (box.h - h) / 2 + shift.y };
  if (axis) {
    next.axisBinding = { ...box.axisBinding };
    if (axis.mode === "date") {
      if (!range || axis.orientation !== "x") next.axisBinding.baseW = w;
      if (!range || axis.orientation !== "y") next.axisBinding.baseH = h;
    }
    positionBoundNode(next, axis, lanes);
  }
  return next;
}

export class SelectionTransform {
  constructor(canvas, outline) {
    this.canvas = canvas;
    this.outline = outline;
    outline.addEventListener("pointerdown", event => {
      const handle = event.target.closest("[data-transform]");
      if (handle && event.button === 0 && !canvas.shouldPan(event)) this.start(event, handle.dataset.transform);
    });
  }

  paint(box) {
    this.outline.hidden = !box;
    this.canvas.world.classList.toggle("shared-transform", Boolean(box));
    if (!box) return;
    Object.assign(this.outline.style, { left: box.x + "px", top: box.y + "px", width: box.w + "px",
      height: box.h + "px", transform: `rotate(${box.rotation}deg)` });
  }

  sync() {
    if (!this.cancel) this.paint(["select", "multi"].includes(state.tool) ? transformSelection()?.box : null);
  }

  start(event, handle, card = null) {
    const selection = card ? { items: new Set([card]), box: geometry(card) } : transformSelection();
    if (!selection || this.cancel) return;
    event.preventDefault();
    event.stopPropagation();
    const { items, box } = selection;
    const canvas = this.canvas, board = state.board;
    const nodes = card ? [card] : board.nodes.filter(n => items.has(n));
    const frames = board.groups.filter(g => items.has(g));
    const origins = new Map([...items].map(item => [item, geometry(item)]));
    const pinOrigins = new Map(internalWaypoints(board, new Set(nodes.map(n => n.id))).map(e => [e, e.waypoints]));
    const paddings = new Map(frames.map(g => [g, g.padding ?? 34]));
    const start = canvas.screenToWorld({ x: event.clientX, y: event.clientY });
    const middle = center(box);
    const rotating = handle === "rotate";
    const originalCard = card && !rotating ? { ...card } : null;
    const axis = originalCard?.axisBinding && board.axes.find(a => a.id === originalCard.axisBinding.axisId);
    const lanes = axis?.mode === "date" ? laneLayout(axis, board.nodes) : null;
    const opposite = rotate((handle.includes("w") ? 1 : -1) * box.w / 2,
      (handle.includes("n") ? 1 : -1) * box.h / 2, box.rotation);
    const pivot = rotating ? middle : { x: middle.x + opposite.x, y: middle.y + opposite.y };
    const dx = start.x - pivot.x, dy = start.y - pivot.y;
    const minScale = Math.max(...[...origins.values()].map(b => Math.min(1, 40 / Math.min(b.w, b.h))));
    const controller = new AbortController();
    const options = { signal: controller.signal };
    const ancestors = new Map();
    for (const item of items) {
      for (const frame of ancestorGroups(item.groupId || item.parentId)) {
        if (!items.has(frame) && !ancestors.has(frame)) ancestors.set(frame, geometry(frame));
      }
    }
    let moved = false, scale = 1, degrees = 0, resized = null;

    const apply = () => {
      if (resized) { Object.assign(card, resized); return; }
      if (card) { card.rotation = box.rotation + degrees; return; }
      for (const [item, original] of origins) Object.assign(item, transformBox(original, pivot, scale, degrees));
      for (const [edge, points] of pinOrigins) edge.waypoints = points.map(p => {
        const delta = rotate((p.x-pivot.x)*scale, (p.y-pivot.y)*scale, degrees);
        return { x: pivot.x+delta.x, y: pivot.y+delta.y };
      });
      for (const [frame, padding] of paddings) frame.padding = padding * scale;
    };
    const update = e => {
      if (e.pointerId !== event.pointerId) return;
      if (board !== state.board || canvas.isGesturing()) return finish(false);
      if (!moved && Math.hypot(e.clientX - event.clientX, e.clientY - event.clientY) < 3) return;
      moved = true;
      const p = canvas.screenToWorld({ x: e.clientX, y: e.clientY });
      if (rotating) {
        degrees = (Math.atan2(p.y - pivot.y, p.x - pivot.x) - Math.atan2(dy, dx)) * 180 / Math.PI;
        if (card) {
          const angle = box.rotation + degrees;
          degrees = (e.shiftKey ? Math.round(angle / 15) * 15 : Math.round(angle * 10) / 10) - box.rotation;
        } else if (e.shiftKey) degrees = Math.round(degrees / 15) * 15;
      } else if (originalCard) {
        resized = resizeCard(originalCard, handle, { x: p.x - start.x, y: p.y - start.y }, e.shiftKey, axis, lanes);
      } else {
        scale = Math.max(minScale, ((p.x - pivot.x) * dx + (p.y - pivot.y) * dy) / (dx * dx + dy * dy || 1));
      }
      apply();
      canvas.queueLiveNodes(nodes);
      for (const frame of frames) canvas.queueLiveItem(frame);
      if (!card) this.paint(transformBox(box, pivot, scale, degrees));
    };
    const finish = save => {
      controller.abort();
      this.cancel = null;
      if (board === state.board && moved) {
        for (const [item, original] of origins) Object.assign(item, original);
        for (const [edge, points] of pinOrigins) edge.waypoints = points;
        if (axis) card.axisBinding = originalCard.axisBinding;
        for (const [frame, padding] of paddings) frame.padding = padding;
        for (const [frame, original] of ancestors) Object.assign(frame, original);
        if (save && (!resized || resized.w !== box.w || resized.h !== box.h)) {
          snapshot(rotating ? "Rotate selection" : "Resize selection");
          apply();
          commit("selection-transform", false);
        }
      }
      canvas.finishLiveTransform("transform");
    };
    if (card) canvas.beginLiveTransform(nodes);
    this.cancel = () => finish(false);
    document.addEventListener("pointermove", update, options);
    document.addEventListener("pointerup", e => {
      if (e.pointerId !== event.pointerId) return;
      if (board === state.board) update(e);
      if (this.cancel) finish(true);
    }, options);
    document.addEventListener("pointercancel", e => { if (e.pointerId === event.pointerId) finish(false); }, options);
    document.addEventListener("keydown", e => {
      if (e.key === "Escape") { e.stopImmediatePropagation(); finish(false); }
    }, { ...options, capture: true });
    window.addEventListener("blur", this.cancel, options);
  }
}
