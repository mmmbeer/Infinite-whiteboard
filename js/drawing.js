import { paletteFor } from "./appearance.js";
import { newNode, snapshot, commit, state } from "./state.js";
import { clamp, isTypingTarget } from "./utils.js";

export const drawingTools = {
  freehand: "Freehand", path: "Path", line: "Line", arrow: "Arrow",
  rectangle: "Rectangle", ellipse: "Ellipse", diamond: "Diamond", triangle: "Triangle", hexagon: "Hexagon", star: "Star",
};
const svgNS = "http://www.w3.org/2000/svg";
export const isDrawing = node => node?.type === "drawing";
export const isOutline = shape => ["rectangle", "ellipse", "diamond", "triangle", "hexagon", "star"].includes(shape);

function strokePath(points, smoothing = 0) {
  if (!points.length) return "";
  if (points.length === 1) return `M ${points[0]} l .01 0`;
  const amount = clamp(Number(smoothing) || 0, 0, 100) / 100;
  if (!amount || points.length < 3) return "M " + points.join(" L ");
  // Average neighboring samples, then round the joins. The stored samples never change.
  const radius = Math.ceil(5 * amount);
  const filtered = points.map(([x,y], i) => {
    if (!i || i === points.length - 1) return [x,y];
    let sx = 0, sy = 0, weights = 0;
    for (let j = Math.max(0, i-radius); j <= Math.min(points.length-1,i+radius); j++) {
      const weight = radius + 1 - Math.abs(j-i);
      sx += points[j][0] * weight; sy += points[j][1] * weight; weights += weight;
    }
    return [x + (sx/weights-x)*amount, y + (sy/weights-y)*amount];
  });
  let d = "M " + filtered[0];
  for (let i = 1; i < filtered.length - 1; i++) {
    const [px,py] = filtered[i-1], [x,y] = filtered[i], [nx,ny] = filtered[i+1];
    const fraction = amount / 2;
    d += ` L ${x+(px-x)*fraction} ${y+(py-y)*fraction} Q ${x} ${y} ${x+(nx-x)*fraction} ${y+(ny-y)*fraction}`;
  }
  return d + " L " + filtered.at(-1);
}

export function drawingPath(node) {
  const { w, h, shape } = node;
  const pad = Math.min(2, w / 4, h / 4);
  const right = w - pad, bottom = h - pad;
  if (shape === "diamond") return `M ${w/2} ${pad} L ${right} ${h/2} L ${w/2} ${bottom} L ${pad} ${h/2} Z`;
  if (shape === "rectangle") return `M ${pad} ${pad} H ${right} V ${bottom} H ${pad} Z`;
  if (shape === "ellipse") {
    const arc = `A ${w/2-pad} ${h/2-pad} 0 1 0`;
    return `M ${pad} ${h/2} ${arc} ${right} ${h/2} ${arc} ${pad} ${h/2} Z`;
  }
  if (shape === "triangle") return `M ${w/2} ${pad} L ${right} ${bottom} H ${pad} Z`;
  if (shape === "hexagon") return strokePath([[w/4,pad],[3*w/4,pad],[right,h/2],[3*w/4,bottom],[w/4,bottom],[pad,h/2]]) + " Z";
  if (shape === "star") {
    const points = Array.from({ length: 10 }, (_, i) => {
      const angle = i * Math.PI / 5 - Math.PI / 2, r = i % 2 ? .43 : 1;
      return [w/2 + Math.cos(angle) * (w/2-pad) * r, h/2 + Math.sin(angle) * (h/2-pad) * r];
    });
    return strokePath(points) + " Z";
  }
  const points = (Array.isArray(node.points) ? node.points : []).filter(p => Array.isArray(p) && p.length === 2 && p.every(Number.isFinite))
    .map(([x,y]) => [x*w, y*h]);
  return strokePath(points, shape === "freehand" ? node.smoothing : 0);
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

function segment(a, b, snap, arrow) {
  const length = Math.hypot(b.x-a.x,b.y-a.y);
  let angle = Math.atan2(b.y-a.y,b.x-a.x);
  if (snap) angle = Math.round(angle/(Math.PI/4)) * Math.PI/4;
  const x = a.x + length*Math.cos(angle), y = a.y + length*Math.sin(angle);
  const points = [[a.x,a.y],[x,y]];
  if (arrow) {
    const head = Math.min(18,length*.35);
    const wing = offset => [x-head*Math.cos(angle+offset),y-head*Math.sin(angle+offset)];
    points.push(wing(-.48),[x,y],wing(.48));
  }
  return points;
}

function previewPath(canvas, color) {
  const svg = document.createElementNS(svgNS, "svg");
  svg.classList.add("drawing-preview");
  const path = document.createElementNS(svgNS, "path");
  path.setAttribute("stroke", color);
  svg.append(path); canvas.world.append(svg);
  return path;
}

function saveDrawing(canvas, shape, color, box, smoothing = 0) {
  const title = shape === "freehand" ? "Freehand stroke" : drawingTools[shape];
  const node = newNode({ type: "drawing", shape, title, color, ...box });
  if (shape === "freehand") node.smoothing = smoothing;
  snapshot("Draw " + title.toLowerCase());
  state.board.nodes.push(node); state.selected = new Set([node.id]); state.selectedEdge = null;
  commit("drawing", false); canvas.refresh("drawing");
}

function startPath(first, canvas, color) {
  const board = state.board;
  const points = [[first.x,first.y]];
  const path = previewPath(canvas, color);
  const controller = new AbortController(), options = { signal: controller.signal };
  const button = document.querySelector("#finish-drawing");
  button.hidden = false; button.disabled = true;
  function cleanup() {
    controller.abort(); path.parentNode.remove(); button.hidden = true;
    canvas.cancelDrawing = null; canvas.addPathPoint = null;
  }
  function finish() {
    cleanup();
    if (points.length >= 2 && state.board === board) saveDrawing(canvas,"path",color,strokeBox(points));
  }
  canvas.cancelDrawing = cleanup;
  canvas.addPathPoint = point => {
    if (state.board !== board) return cleanup();
    const last = points.at(-1);
    if (Math.hypot(point.x-last[0],point.y-last[1])*board.viewport.zoom < 3) {
      if (points.length >= 2) finish();
      return;
    }
    points.push([point.x,point.y]); button.disabled = false;
    path.setAttribute("d",strokePath(points));
  };
  canvas.viewport.addEventListener("pointermove", event => {
    if (event.pointerType === "touch") return;
    const p = canvas.screenToWorld({x:event.clientX,y:event.clientY});
    path.setAttribute("d",strokePath([...points,[p.x,p.y]]));
  }, options);
  button.addEventListener("click", finish, options);
  document.addEventListener("keydown", event => {
    if (event.key !== "Enter" || isTypingTarget(event.target) || points.length < 2) return;
    event.preventDefault(); event.stopImmediatePropagation(); finish();
  }, { ...options, capture:true });
  window.addEventListener("blur", cleanup, options);
}

export function startDrawing(event, canvas, shape, smoothing) {
  const board = state.board;
  const worldPoint = e => canvas.screenToWorld({ x: e.clientX, y: e.clientY });
  const start = worldPoint(event);
  const color = paletteFor(board.settings).colors[0];
  if (canvas.addPathPoint) return canvas.addPathPoint(start);
  if (canvas.cancelDrawing) return;
  if (shape === "path") return startPath(start,canvas,color);
  let end = start, square = event.shiftKey;
  const points = [[start.x, start.y]];
  const path = previewPath(canvas, color);
  const controller = new AbortController();
  const options = { signal: controller.signal };
  let frame = 0;
  const isSegment = shape === "line" || shape === "arrow";
  function paint() {
    frame = 0;
    if (shape === "freehand") path.setAttribute("d", strokePath(points,smoothing));
    else if (isSegment) path.setAttribute("d", strokePath(segment(start,end,square,shape === "arrow")));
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
    controller.abort(); cancelAnimationFrame(frame); path.parentNode.remove(); canvas.cancelDrawing = null;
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
    let box;
    if (shape === "freehand") box = strokeBox(points);
    else if (isSegment) box = strokeBox(segment(start,tap ? { x:start.x+140,y:start.y } : end,square,shape === "arrow"));
    else box = tap ? { ...start, w: 140, h: 100 } : shapeBox(start,end,square);
    saveDrawing(canvas,shape,color,box,smoothing);
  }, options);
  canvas.viewport.addEventListener("lostpointercapture", e => { if (e.pointerId === event.pointerId) cleanup(); }, options);
  document.addEventListener("pointercancel", e => { if (e.pointerId === event.pointerId) cleanup(); }, options);
  window.addEventListener("blur", cleanup, options);
}
