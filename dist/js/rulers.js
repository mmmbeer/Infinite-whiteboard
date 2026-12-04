import { rulerTicks, rulerValueLabel } from "./ruler-scale.js";
import { escapeHtml } from "./utils.js";

// Translate the marked strip during a pan. Rebuild only when ticks enter/leave it or scale changes.
function paint(track, marks, bookmarks, start, zoom, direction) {
  const side = direction === "x" ? "left" : "top";
  const first = marks[0]?.position ?? start;
  const offset = (first - start) * zoom;
  track.style.transform = direction === "x" ? `translateX(${offset}px)` : `translateY(${offset}px)`;
  const html = marks.map(tick => {
    const label = tick.major ? `<b>${escapeHtml(tick.label)}</b>` : "";
    return `<i class="ruler-mark${tick.major ? " major" : ""}" style="${side}:${(tick.position - first) * zoom}px">${label}</i>`;
  }).join("") + bookmarks.map(({ rulerPosition, name }) =>
    `<i class="ruler-bookmark" title="${escapeHtml(name)}" style="${side}:${(rulerPosition - first) * zoom}px"></i>`
  ).join("");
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
  const bookmarks = board.bookmarks.filter(b =>
    Number.isFinite(b?.rulerPosition) && b.rulerPosition >= start - margin && b.rulerPosition <= end + margin);
  if (scale.visible) paint(edge.firstElementChild, ticks, bookmarks, start, view.zoom, direction);
  for (const element of objects) {
    // Item drags update the element's world position before this paint.
    const position = parseFloat(element.style[direction === "x" ? "left" : "top"]);
    const length = Number(element.dataset.length);
    const marks = ticks.filter(tick => tick.position >= position && tick.position <= position + length);
    const pins = bookmarks.filter(b => b.rulerPosition >= position && b.rulerPosition <= position + length);
    paint(element.querySelector(".ruler-track"), marks, pins, position, 1, direction);
  }
}

function placeReadout(mark, offset, extent, screenOffset, screenExtent, label, zoom) {
  mark.hidden = offset < 0 || offset > extent || screenOffset < 0 || screenOffset > screenExtent;
  if (mark.hidden) return;
  mark.style.setProperty("--position", offset + "px");
  // Put the label on the side with more visible space. The hairline stays at the exact center.
  mark.classList.toggle("before", Math.min(offset * zoom, screenOffset) >
    Math.min((extent - offset) * zoom, screenExtent - screenOffset));
  if (mark.firstElementChild.textContent !== label) mark.firstElementChild.textContent = label;
}

export function renderRulerTarget(board, viewport, item) {
  if (!item) {
    for (const mark of viewport.querySelectorAll(".ruler-readout:not([hidden]), .ruler-projection:not([hidden])")) mark.hidden = true;
    return;
  }
  const { ruler } = board.settings, view = board.viewport;
  const horizontal = ruler.orientation === "x";
  const objects = viewport.querySelectorAll(".timeline-ruler");
  if (!ruler.visible && !objects.length) return;
  // Board items rotate around their center. Collapsed frames use their visible height.
  let width = item.w, height = item.collapsed ? 1 : item.h;
  if (item.orientation) {
    const thickness = item.mode === "ruler" ? 27 / view.zoom : null;
    width = item.orientation === "x" ? item.length : thickness ?? 145;
    height = item.orientation === "y" ? item.length : thickness ?? 68;
  }
  const x = item.x + width / 2, y = item.y + height / 2;
  const position = horizontal ? x : y;
  const screen = view[ruler.orientation] + position * view.zoom;
  const extent = horizontal ? viewport.clientWidth : viewport.clientHeight;
  const label = rulerValueLabel(ruler, position, view.zoom);
  if (ruler.visible) {
    placeReadout(viewport.querySelector("#canvas-ruler .ruler-readout"), screen, extent, screen, extent, label, 1);
    const guide = viewport.querySelector(".ruler-projection");
    guide.hidden = screen < 0 || screen > extent;
    guide.dataset.direction = ruler.orientation;
    guide.style.setProperty("--position", screen + "px");
    const perpendicular = horizontal ? view.y + y * view.zoom : view.x + x * view.zoom;
    guide.style.setProperty("--length", Math.max(0, perpendicular - 27) + "px");
  }
  for (const object of objects) {
    const start = parseFloat(object.style[horizontal ? "left" : "top"]);
    placeReadout(object.querySelector(".ruler-readout"), position - start, Number(object.dataset.length),
      screen, extent, label, view.zoom);
  }
}
