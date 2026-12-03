import { stackRank } from "./layer-order.js";
import { dateTicks, initializeTimeline, laneLayout } from "./timeline.js";
import { rulerTicks } from "./ruler-scale.js";
import { paletteFor } from "./appearance.js";
import { state, commit, snapshot } from "./state.js";
import { isEffectivelyHidden, isEffectivelyLocked } from "./item-tree.js";
import { escapeHtml, uid } from "./utils.js";

export function newAxis({ x, y, orientation = "x", label = "Timeline", eras = [], mode = "eras", min = 0, max = 100, step = 25, length = 900, startDate, endDate, lanes }, board = state.board) {
  min = Number(min) || 0; max = Number(max); if (!Number.isFinite(max) || max <= min) max = min + 100; step = Math.max(0.0001, Number(step) || (max - min) / 4);
  const axis = { id: uid("axis"), x, y, orientation, label, eras, mode, min, max, step, length, color: paletteFor(board.settings).colors[board.axes.length % 9], locked: false, hidden: false };
  if (mode === "date") { Object.assign(axis, { startDate, endDate, lanes }); initializeTimeline(axis); }
  return axis;
}

export function createAxis(options) {
  const axis = newAxis(options);
  snapshot();
  state.board.axes.push(axis); state.selectedEdge = null; state.selected.clear(); state.selected.add(axis.id); commit("axes", false); return axis;
}

export function axisTicks(axis, zoom = state.board?.viewport?.zoom || 1) {
  if (axis.mode === "ruler") {
    const start = axis[axis.orientation];
    return rulerTicks(state.board.settings.ruler, start, start + axis.length, zoom).filter(t => t.major)
      .map(t => ({ value: t.label, ratio: (t.position - start) / axis.length }));
  }
  if (axis.mode === "date") return dateTicks(axis);
  if (axis.mode !== "number") return axis.eras.map((value, index) => ({ value, ratio: index / Math.max(1, axis.eras.length - 1) }));
  const span = axis.max - axis.min;
  const intervals = Math.ceil(span / axis.step);
  const count = Math.min(100, Math.max(1, intervals));
  return Array.from({ length: count + 1 }, (_, index) => {
    const offset = intervals > count ? span * index / count : Math.min(index * axis.step, span);
    return { value: Number((axis.min + offset).toFixed(6)), ratio: offset / span };
  });
}

export function renderAxes(layer) {
  layer.innerHTML = state.board.axes.filter((axis) => !isEffectivelyHidden(axis)).map((axis) => {
    const linked = axis.mode === "ruler";
    const direction = axis.orientation === "y" ? "y" : "x";
    const ticks = linked ? '<div class="ruler-strip"><div class="ruler-track"></div><span class="ruler-readout" hidden><b></b></span></div>' : axisTicks(axis).map((tick) => `<span class="axis-tick" style="${axis.orientation === "x" ? "left" : "top"}:${tick.ratio * 100}%" data-axis-value="${escapeHtml(tick.value)}"><span>${escapeHtml(tick.value)}</span></span>`).join("");
    const lanes = axis.mode === "date" ? laneLayout(axis, state.board.nodes).map(lane =>
      `<div class="timeline-lane" style="--lane-offset:${lane.offset}px"><span>${escapeHtml(lane.name)}</span></div>`).join("") : "";
    const extra = linked ? `data-direction="${direction}" data-length="${Number(axis.length)}"` : "";
    return `<div class="axis ${direction} ${linked ? "timeline-ruler" : ""} ${axis.locked ? "locked" : ""} ${state.selected.has(axis.id) ? "selected" : ""}"
      data-id="${escapeHtml(axis.id)}" ${extra} style="z-index:${stackRank(state.board, axis.id)};left:${Number(axis.x)}px;top:${Number(axis.y)}px;--axis-length:${Number(axis.length)}px;--axis-color:${escapeHtml(axis.color)}">
      <strong class="axis-label">${axis.locked ? "▣ " : ""}${escapeHtml(axis.label)}</strong>${ticks}${lanes}</div>`;
  }).join("");
}
