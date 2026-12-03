import { dateAt, dateRatio } from "./timeline.js";
import { positionBoundNode } from "./axis-bindings.js";
import { state, snapshot, commit } from "./state.js";

export function stretchTimelineEvent(event, node, end, canvas) {
  event.preventDefault();
  event.stopPropagation();
  const board = state.board;
  const axis = board.axes.find(a => a.id === node.axisBinding?.axisId);
  if (axis?.mode !== "date") return;
  const original = { ...node.axisBinding };
  const along = axis.orientation;
  const start = canvas.screenToWorld({ x: event.clientX, y: event.clientY });
  const initialDate = end === "start" ? original.value : original.endDate || original.value;
  const datePosition = axis[along] + dateRatio(axis, initialDate) * axis.length;
  const controller = new AbortController();
  const options = { signal: controller.signal };
  const restore = () => {
    node.axisBinding = { ...original };
    positionBoundNode(node, axis);
  };
  const finish = () => { controller.abort(); canvas.setCancelStretch(null); };
  const cancel = () => {
    finish();
    restore();
    canvas.finishLiveTransform("cancel-stretch");
  };
  canvas.setCancelStretch(cancel);
  canvas.beginLiveTransform([node]);
  function update(e) {
    const point = canvas.screenToWorld({ x: e.clientX, y: e.clientY });
    const date = dateAt(axis, datePosition + point[along] - start[along]);
    const fixed = end === "start" ? original.endDate || original.value : original.value;
    node.axisBinding.value = date < fixed ? date : fixed;
    node.axisBinding.endDate = date === fixed ? undefined : date > fixed ? date : fixed;
    positionBoundNode(node, axis);
    canvas.queueLiveNodes([node]);
  }
  let moved = false;
  document.addEventListener("pointermove", e => {
    if (e.pointerId !== event.pointerId) return;
    if (canvas.isGesturing() || state.board !== board) return cancel();
    if (!moved && Math.hypot(e.clientX - event.clientX, e.clientY - event.clientY) < 4) return;
    moved = true; update(e);
  }, options);
  document.addEventListener("pointerup", e => {
    if (e.pointerId !== event.pointerId) return;
    if (!moved || canvas.isGesturing() || state.board !== board) return cancel();
    finish(); restore(); snapshot("Stretch timeline event");
    update(e); commit("timeline", false); canvas.finishLiveTransform("timeline");
  }, options);
  document.addEventListener("pointercancel", e => { if (e.pointerId === event.pointerId) cancel(); }, options);
  window.addEventListener("blur", cancel, options);
  document.addEventListener("keydown", e => {
    if (e.key === "Escape") { e.stopImmediatePropagation(); cancel(); }
  }, { ...options, capture: true });
}
