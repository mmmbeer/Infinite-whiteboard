import { orthogonalPoints, middleOfPolyline } from "./orthogonal.js";
import { clamp } from "./utils.js";

export const linePatterns = {
  __proto__: null,
  solid: [], dashed: [9, 6], dotted: [2, 6], "dash-dot": [12, 5, 2, 5], "long-dash": [20, 7],
};

const sides = { __proto__: null, n: [0, -1], e: [1, 0], s: [0, 1], w: [-1, 0] };

export function rotate(x, y, angle) {
  const radians = angle * Math.PI / 180;
  return { x: x * Math.cos(radians) - y * Math.sin(radians), y: x * Math.sin(radians) + y * Math.cos(radians) };
}

export function anchorPoint(node, side, offset = .5) {
  const [nx, ny] = sides[side] || sides.e;
  const fraction = Number.isFinite(offset) ? clamp(offset, 0, 1) : .5;
  const angle = node.rotation || 0;
  const local = rotate((nx ? nx / 2 : fraction - .5) * node.w, (ny ? ny / 2 : fraction - .5) * node.h, angle);
  return { x: node.x + node.w / 2 + local.x, y: node.y + node.h / 2 + local.y, normal: rotate(nx, ny, angle) };
}

export function nearestPort(node, point, snapRadius = 0) {
  const p = rotate(point.x - node.x - node.w / 2, point.y - node.y - node.h / 2, -(node.rotation || 0));
  let nearest = null;
  for (const side of Object.keys(sides)) {
    const horizontal = side === "n" || side === "s";
    const ratio = clamp(.5 + (horizontal ? p.x / node.w : p.y / node.h), 0, 1);
    const offset = Math.round(ratio * 1000) / 1000;
    const port = anchorPoint(node, side, offset);
    const distance = Math.hypot(point.x - port.x, point.y - port.y);
    if (!nearest || distance < nearest.distance) nearest = { nodeId: node.id, anchor: side, offset, point: port, distance };
  }
  const standard = Math.round(nearest.offset * 2) / 2;
  const port = anchorPoint(node, nearest.anchor, standard);
  if (snapRadius > 0 && Math.hypot(point.x - port.x, point.y - port.y) <= snapRadius) {
    return { ...nearest, offset: standard, point: port, snapped: true };
  }
  return nearest;
}

export function controlPoints(start, end) {
  const distance = clamp(Math.hypot(end.x - start.x, end.y - start.y) * .44, 48, 250);
  return [start, end].map((point) => ({ x: point.x + point.normal.x * distance, y: point.y + point.normal.y * distance }));
}

export function pathGeometry(start, end, type, sourceBox, targetBox) {
  const move = `M ${start.x} ${start.y}`;
  const midpoint = { x: (start.x + end.x) / 2, y: (start.y + end.y) / 2 };
  if (type === "orthogonal") {
    const points = orthogonalPoints(start, end, sourceBox, targetBox);
    return { d: move + points.slice(1).map(p => ` L ${p.x} ${p.y}`).join(""),
      midpoint: middleOfPolyline(points), first: points[1] || end, last: points.at(-2) || start };
  }
  if (type === "straight") return { d: `${move} L ${end.x} ${end.y}`, midpoint, first: end, last: start };
  const [a, b] = controlPoints(start, end);
  return { d: `${move} C ${a.x} ${a.y}, ${b.x} ${b.y}, ${end.x} ${end.y}`, midpoint, first: a, last: b };
}
