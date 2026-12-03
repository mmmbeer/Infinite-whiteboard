import { paletteFor } from "./appearance.js";
import { newNode, snapshot, commit, state } from "./state.js";

const labels = { freehand: "Freehand stroke", rectangle: "Rectangle", ellipse: "Ellipse", diamond: "Diamond" };
const svgNS = "http://www.w3.org/2000/svg";
export const isDrawing = node => node?.type === "drawing";

function polyline(points) {
  if (!points.length) return "";
  if (points.length === 1) return `M ${points[0]} l .01 0`;
  return "M " + points.join(" L ");
}

// Build the same path for the canvas, PNG export, and gesture preview.
export function drawingPath(node) {
  const { w, h } = node;
  const pad = Math.min(2, w / 4, h / 4);
  const right = w - pad, bottom = h - pad;
  if (node.shape === "diamond") return `M ${w/2} ${pad} L ${right} ${h/2} L ${w/2} ${bottom} L ${pad} ${h/2} Z`;
  if (node.shape === "rectangle") return `M ${pad} ${pad} H ${right} V ${bottom} H ${pad} Z`;
  if (node.shape === "ellipse") {
    const arc = `A ${w/2-pad} ${h/2-pad} 0 1 0`;
    return `M ${pad} ${h/2} ${arc} ${right} ${h/2} ${arc} ${pad} ${h/2} Z`;
  }
  const points = (Array.isArray(node.points) ? node.points : []).filter(p => Array.isArray(p) && p.every(Number.isFinite) && p.length === 2);
  return polyline(points.map(([x,y]) => [x*w, y*h]));
}

function shapeBox(a, b, square) {
  let dx = b.x - a.x, dy = b.y - a.y;
  if (square) {
    const size = Math.max(Math.abs(dx), Math.abs(dy));
    dx = size * (Math.sign(dx) || 1);
    dy = size * (Math.sign(dy) || 1);
  }
  return { x: a.x + Math.min(0, dx), y: a.y + Math.min(0, dy), w: Math.max(4, Math.abs(dx)), h: Math.max(4, Math.abs(dy)) };
}

function strokeBox(points) {
  let left = Infinity, top = Infinity, right = -Infinity, bottom = -Infinity;
  for (const [x,y] of points) {
    left = Math.min(left,x); right = Math.max(right,x);
    top = Math.min(top,y); bottom = Math.max(bottom,y);
  }
  const x = left - 2, y = top - 2, w = right - left + 4, h = bottom - top + 4;
  return { x, y, w, h, points: points.map(([px,py]) => [(px-x)/w, (py-y)/h]) };
}

export function startDrawing(event, canvas, shape) {
  const board = state.board;
  const worldPoint = e => canvas.screenToWorld({ x: e.clientX, y: e.clientY });
  const start = worldPoint(event);
  let end = start, square = event.shiftKey;
  const points = [[start.x, start.y]];
  const color = paletteFor(board.settings).colors[0];
  const preview = document.createElementNS(svgNS, "svg");
  preview.classList.add("drawing-preview");
  const path = document.createElementNS(svgNS, "path");
  path.setAttribute("stroke", color);
  preview.append(path); canvas.world.append(preview);
  const controller = new AbortController();
  const options = { signal: controller.signal };
  let frame = 0;
  function paint() {
    frame = 0;
    if (shape === "freehand") path.setAttribute("d", polyline(points));
    else {
      const box = shapeBox(start, end, square);
      path.setAttribute("transform", `translate(${box.x} ${box.y})`);
      path.setAttribute("d", drawingPath({ shape, ...box }));
    }
  }
  function sample(e) {
    end = worldPoint(e); square = e.shiftKey;
    if (shape !== "freehand") return;
    const [x,y] = points.at(-1);
    if (Math.hypot(end.x-x, end.y-y) * board.viewport.zoom >= 1) points.push([end.x,end.y]);
  }
  function cleanup() {
    controller.abort(); cancelAnimationFrame(frame); preview.remove(); canvas.cancelDrawing = null;
    if (canvas.viewport.hasPointerCapture(event.pointerId)) canvas.viewport.releasePointerCapture(event.pointerId);
  }
  canvas.cancelDrawing = cleanup;
  canvas.viewport.setPointerCapture(event.pointerId);
  paint();
  document.addEventListener("pointermove", e => {
    if (e.pointerId !== event.pointerId) return;
    const samples = e.getCoalescedEvents?.() || [];
    for (const s of samples) sample(s);
    sample(e);
    if (!frame) frame = requestAnimationFrame(paint);
  }, options);
  document.addEventListener("pointerup", e => {
    if (e.pointerId !== event.pointerId) return;
    sample(e); cleanup();
    if (state.board !== board || canvas.isGesturing()) return;
    const tap = Math.hypot(e.clientX-event.clientX, e.clientY-event.clientY) < 3;
    const box = shape === "freehand" ? strokeBox(points) : tap ? { ...start, w: 140, h: 100 } : shapeBox(start,end,square);
    const node = newNode({ type: "drawing", shape, title: labels[shape], color, ...box });
    snapshot("Draw " + labels[shape].toLowerCase());
    board.nodes.push(node); state.selected = new Set([node.id]); state.selectedEdge = null;
    commit("drawing", false); canvas.refresh("drawing");
  }, options);
  canvas.viewport.addEventListener("lostpointercapture", e => { if (e.pointerId === event.pointerId) cleanup(); }, options);
  document.addEventListener("pointercancel", e => { if (e.pointerId === event.pointerId) cleanup(); }, options);
  window.addEventListener("blur", cleanup, options);
}
