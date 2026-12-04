import { internalWaypoints, shiftWaypoints } from "./waypoint-data.js";
import { movableBranch } from "./skill-tree.js";
import { moveDatedNode } from "./timeline.js";
import { commit, snapshot, state } from "./state.js";
import { isEffectivelyLocked, movableItemsForSelection, topLevelSelection } from "./item-tree.js";
import { snapAdjustment, snapCandidates } from "./arrange.js";
import { attachNodeToAxis, findAxisAttachment, settleAxisBindings } from "./axis-bindings.js";

export function selectAndDrag(event, item, canvas, branch = false) {
  if (event.button !== 0 || !item || isEffectivelyLocked(item)) return;
  const board = state.board;
  if (branch && item.axisBinding) return;
  const toggle = !branch && (event.shiftKey || event.ctrlKey || event.metaKey || state.tool === "multi");
  const wasSelected = state.selected.has(item.id);
  if (branch || !wasSelected) {
    if (!toggle) state.selected.clear();
    state.selected.add(item.id);
  }
  state.selectedEdge = null;
  canvas.refreshSelection();

  const isNode = board.nodes.includes(item);
  const control = event.target.closest("a,button,input,select,textarea,[contenteditable=true]");
  const canDrag = ["multi", "select"].includes(state.tool) && (branch || (!control &&
    (!isNode || state.selected.size > 1 || toggle || event.target.closest(".node-bar, [data-style=frameless] .node-image, [data-style=drawing], [data-style=free-text]"))));
  if (!canDrag && !(toggle && wasSelected)) return;
  if (canDrag) event.preventDefault();

  const controller = new AbortController();
  const options = { signal: controller.signal };
  const screen = { x: event.clientX, y: event.clientY };
  const start = canvas.screenToWorld(screen);
  let moved = false, lockAxis = null;
  let pointer = screen;
  let holdingShift = false, bypassSnap = false;
  let pinOrigins, origins, nodes, framesAndAxes, top, ids, delta, lines;
  function place(dx, dy) {
    for (const [edge, points] of pinOrigins) edge.waypoints = shiftWaypoints(points, dx, dy);
    for (const [entry, origin] of origins) {
      entry.x = origin.x + dx;
      entry.y = origin.y + dy;
    }
  }
  function cleanup() {
    controller.abort();
    canvas.cancelItemDrag = null;
    canvas.setRulerTarget(null);
  }
  const cancel = () => {
    cleanup();
    if (!moved || state.board !== board) return;
    place(0, 0);
    canvas.showGuides();
    canvas.finishLiveTransform("cancel-move");
  };
  canvas.cancelItemDrag = cancel;
  function updatePosition(point, modifiers) {
    const shift = Boolean(modifiers.shiftKey);
    const bypass = Boolean(modifiers.ctrlKey || modifiers.metaKey || modifiers.altKey);
    if (delta && point.x === pointer.x && point.y === pointer.y && shift === holdingShift && bypass === bypassSnap) return;
    pointer = point;
    holdingShift = shift;
    bypassSnap = bypass;
    const world = canvas.screenToWorld(point);
    const dx = world.x - start.x, dy = world.y - start.y;
    if (!shift) lockAxis = null;
    else if (!lockAxis && (dx || dy)) lockAxis = Math.abs(dx) >= Math.abs(dy) ? "x" : "y";
    place(0, 0);
    if (board.settings.snapEnabled && !bypass) lines ??= snapCandidates(ids);
    delta = snapAdjustment(top, dx, dy, { zoom: board.viewport.zoom, disable: bypass,
      along: lockAxis, movingIds: ids, lines });
    place(delta.dx, delta.dy);
    canvas.showGuides(delta.guides);
    canvas.queueLiveNodes(nodes);
    for (const entry of framesAndAxes) canvas.queueLiveItem(entry);
  }

  const move = (e) => {
    if (e.pointerId !== event.pointerId || !canDrag) return;
    if (state.board !== board || canvas.isGesturing()) return cancel();
    if (!moved) {
      if (Math.hypot(e.clientX - screen.x, e.clientY - screen.y) < 5) return;
      canvas.cancelLongPress();
      // A modifier click adds the item. A drag on an unselected item moves just that item.
      if (!branch && toggle && !wasSelected && state.tool === "select" && state.selected.size > 1) {
        state.selected.clear(); state.selected.add(item.id);
        canvas.refreshSelection();
      }
      const movers = new Set(branch ? movableBranch(item.id) : movableItemsForSelection());
      if (!branch) {
        for (const n of board.nodes) {
          if (n.axisBinding && state.selected.has(n.axisBinding.axisId) && !isEffectivelyLocked(n)) movers.add(n);
        }
      }
      origins = new Map([...movers].map((entry) => [entry, { x: entry.x, y: entry.y }]));
      ids = new Set([...movers].map((entry) => entry.id));
      pinOrigins = new Map(internalWaypoints(board, ids).map(edge => [edge, edge.waypoints]));
      nodes = board.nodes.filter((n) => movers.has(n));
      framesAndAxes = [...board.groups, ...board.axes].filter((entry) => movers.has(entry));
      top = topLevelSelection().filter((entry) => !isEffectivelyLocked(entry));
      canvas.setRulerTarget(item);
      canvas.beginLiveTransform(nodes);
      moved = true;
    }
    updatePosition({ x: e.clientX, y: e.clientY }, e);
  };
  document.addEventListener("pointermove", move, options);
  document.addEventListener("pointerup", (e) => {
    if (e.pointerId !== event.pointerId) return;
    if (state.board !== board || canvas.isGesturing()) return cancel();
    if (moved) updatePosition({ x: e.clientX, y: e.clientY }, e);
    cleanup();
    if (!moved) {
      if (toggle && wasSelected && (event.pointerType !== "touch" || e.timeStamp - event.timeStamp < 550)) {
        state.selected.delete(item.id);
        canvas.refreshSelection();
      }
      return;
    }
    if (!delta.dx && !delta.dy) {
      canvas.showGuides();
      canvas.finishLiveTransform("cancel-move");
      return;
    }
    place(0, 0);
    snapshot(branch ? "Move branch" : "Move selection");
    place(delta.dx, delta.dy);
    for (const node of nodes) {
      const axis = board.axes.find(axis => axis.id === node.axisBinding?.axisId);
      if (axis?.mode === "date" && !ids.has(axis.id)) moveDatedNode(node, axis, { x: delta.dx, y: delta.dy }, board.nodes);
    }
    if (!bypassSnap && !branch && isNode && !["drawing","free-text"].includes(item.type) && !item.axisBinding?.laneId && state.selected.size === 1 && board.settings.axisSnap !== false) {
      const target = findAxisAttachment(item, 28 / board.viewport.zoom, lockAxis);
      if (target) attachNodeToAxis(item, target.axis, target.value, true);
    }
    settleAxisBindings(ids);
    canvas.showGuides();
    commit("move", false);
    canvas.finishLiveTransform("move");
  }, options);
  document.addEventListener("pointercancel", (e) => { if (e.pointerId === event.pointerId) cancel(); }, options);
  function keyChanged(e) {
    if (!moved) return;
    if (state.board !== board || canvas.isGesturing()) return cancel();
    if (e.key === "Escape" && e.type === "keydown") { e.stopImmediatePropagation(); cancel(); }
    else if (["Control", "Meta", "Shift", "Alt"].includes(e.key)) updatePosition(pointer, e);
  }
  document.addEventListener("keydown", keyChanged, { ...options, capture: true });
  document.addEventListener("keyup", keyChanged, { ...options, capture: true });
  window.addEventListener("blur", cancel, options);
}
