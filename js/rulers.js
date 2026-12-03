import { rulerTicks } from "./ruler-scale.js";
import { escapeHtml } from "./utils.js";

// Translate the marked strip during a pan. Rebuild only when ticks enter/leave it or scale changes.
function paint(track, marks, start, zoom, direction) {
  const side = direction === "x" ? "left" : "top";
  const first = marks[0]?.position ?? start;
  const offset = (first - start) * zoom;
  track.style.transform = direction === "x" ? `translateX(${offset}px)` : `translateY(${offset}px)`;
  const html = marks.map(tick => {
    const label = tick.major ? `<b>${escapeHtml(tick.label)}</b>` : "";
    return `<i class="ruler-mark${tick.major ? " major" : ""}" style="${side}:${(tick.position - first) * zoom}px">${label}</i>`;
  }).join("");
  if (html !== track.lastMarks) { track.innerHTML = html; track.lastMarks = html; }
}

export function renderRulers(board, edge, layer, viewport) {
  const scale = board.settings.ruler, view = board.viewport, direction = scale.orientation;
  edge.hidden = !scale.visible;
  edge.dataset.direction = direction;
  const objects = layer.querySelectorAll(".timeline-ruler");
  if (!scale.visible && !objects.length) return;
  const start = -view[direction] / view.zoom;
  const extent = direction === "x" ? viewport.clientWidth : viewport.clientHeight;
  const end = start + extent / view.zoom;
  const margin = 110 / view.zoom;
  const ticks = rulerTicks(scale, start - margin, end + margin, view.zoom);
  if (scale.visible) paint(edge.firstElementChild, ticks, start, view.zoom, direction);
  for (const element of objects) {
    // Item drags update the element's world position before this paint.
    const position = parseFloat(element.style[direction === "x" ? "left" : "top"]);
    const length = Number(element.dataset.length);
    const marks = ticks.filter(tick => tick.position >= position && tick.position <= position + length);
    paint(element.querySelector(".ruler-track"), marks, position, 1, direction);
  }
}
