import { routedLegs, middleOfPolyline } from "./orthogonal.js";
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

function unit(x, y) {
  const length = Math.hypot(x, y) || 1;
  return { x: x / length, y: y / length };
}

export function pathGeometry(start, end, type, sourceBox, targetBox, obstacles = [], waypoints = []) {
  let d = `M ${start.x} ${start.y}`;
  if (type === "orthogonal") {
    const legs = routedLegs(start, end, sourceBox, targetBox, obstacles, waypoints);
    const points = [start, ...legs.flatMap(leg => leg.slice(1))];
    d += points.slice(1).map(p => ` L ${p.x} ${p.y}`).join("");
    return { d, reverseD:"M " + points.toReversed().map(p => p.x + " " + p.y).join(" L "), points, midpoint: middleOfPolyline(points), handles: legs.map(middleOfPolyline),
      first: points[1] || end, last: points.at(-2) || start };
  }
  const points = [start, ...waypoints, end], handles = [], reverse = [];
  let first = end, last = start;
  for (let i = 1; i < points.length; i++) {
    const a = points[i-1], b = points[i];
    let midpoint = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
    if (type === "straight") {
      d += ` L ${b.x} ${b.y}`;
      reverse.push(` L ${a.x} ${a.y}`);
      if (i === 1) first = b;
      last = a;
    } else {
      const normalA = i === 1 ? start.normal : unit(b.x - points[i-2].x, b.y - points[i-2].y);
      const normalB = i === points.length-1 ? end.normal : unit(a.x - points[i+1].x, a.y - points[i+1].y);
      const [c1, c2] = controlPoints({ ...a, normal: normalA }, { ...b, normal: normalB });
      d += ` C ${c1.x} ${c1.y}, ${c2.x} ${c2.y}, ${b.x} ${b.y}`;
      reverse.push(` C ${c2.x} ${c2.y}, ${c1.x} ${c1.y}, ${a.x} ${a.y}`);
      midpoint = { x: (a.x+3*c1.x+3*c2.x+b.x)/8, y: (a.y+3*c1.y+3*c2.y+b.y)/8 };
      if (i === 1) first = c1;
      last = c2;
    }
    handles.push(midpoint);
  }
  return { d, reverseD:`M ${end.x} ${end.y}` + reverse.reverse().join(""), handles, midpoint: points.length % 2 ? points[(points.length-1)/2] : handles[(handles.length-1)/2], first, last };
}
