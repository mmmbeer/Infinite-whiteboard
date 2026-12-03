import { crosses, routeLeg, simplify } from "./obstacle-routing.js";
const point = (x, y) => ({ x, y });
const same = (a, b) => a.x === b.x && a.y === b.y;
const distance = (a, b) => Math.abs(a.x - b.x) + Math.abs(a.y - b.y);

function exitPoint(port, box, obstacle, gap) {
  const horizontal = Math.abs(port.normal.x) >= Math.abs(port.normal.y);
  const along = horizontal ? "x" : "y", across = horizontal ? "y" : "x";
  const length = horizontal ? "w" : "h";
  const sign = Math.sign(port.normal[along]);
  const edge = box ? box[along] + (sign > 0 ? box[length] : 0) : port[along];
  if (obstacle) {
    const clearance = sign > 0 ? obstacle[along] - edge : edge - obstacle[along] - obstacle[length];
    if (clearance >= 0) gap = Math.min(gap, clearance / 2);
  }
  return { [along]: edge + sign * gap, [across]: port[across] };
}

// Score short doglegs first. Outside channels handle ports on the far sides of cards.
export function orthogonalPoints(start, end, sourceBox, targetBox) {
  const gap = Math.min(18, Math.max(1, distance(start, end) / 4));
  const a = exitPoint(start, sourceBox, targetBox, gap), b = exitPoint(end, targetBox, sourceBox, gap);
  const boxes = [sourceBox, targetBox].filter(Boolean);
  const left = Math.min(a.x, b.x, ...boxes.map(box => box.x - gap));
  const right = Math.max(a.x, b.x, ...boxes.map(box => box.x + box.w + gap));
  const top = Math.min(a.y, b.y, ...boxes.map(box => box.y - gap));
  const bottom = Math.max(a.y, b.y, ...boxes.map(box => box.y + box.h + gap));
  let best, bestScore = Infinity;
  function consider(middle) {
    const points = [];
    let score = 0;
    for (const p of [start, a, ...middle, b, end]) {
      if (points.length && same(p, points.at(-1))) continue;
      const prev = points.at(-1), earlier = points.at(-2);
      if (earlier && (earlier.x === prev.x && prev.x === p.x || earlier.y === prev.y && prev.y === p.y)) {
        if (distance(earlier, p) < distance(earlier, prev) + distance(prev, p) - .0001) score += 1e8;
        else points.pop();
      }
      points.push(p);
    }
    for (let i = 1; i < points.length; i++) {
      const p = points[i - 1], q = points[i];
      score += distance(p, q) + 8;
      for (const box of boxes) {
        // A rotated port can start inside its axis-aligned bounding box.
        if (box === sourceBox && i === 1 || box === targetBox && i === points.length - 1) continue;
        if (crosses(p, q, box)) score += 1e8;
      }
    }
    if (score < bestScore) { bestScore = score; best = points; }
  }
  const xs = [(a.x + b.x) / 2, left, right], ys = [(a.y + b.y) / 2, top, bottom];
  if (sourceBox && targetBox) {
    const innerX = Math.min(sourceBox.x + sourceBox.w, targetBox.x + targetBox.w);
    const innerY = Math.min(sourceBox.y + sourceBox.h, targetBox.y + targetBox.h);
    const outerX = Math.max(sourceBox.x, targetBox.x), outerY = Math.max(sourceBox.y, targetBox.y);
    if (innerX < outerX) xs.push((innerX + outerX) / 2);
    if (innerY < outerY) ys.push((innerY + outerY) / 2);
  }
  for (const x of xs) consider([point(x, a.y), point(x, b.y)]);
  for (const y of ys) consider([point(a.x, y), point(b.x, y)]);
  consider([point(a.x, b.y)]);
  consider([point(b.x, a.y)]);
  return best;
}

export function middleOfPolyline(points) {
  let remaining = points.slice(1).reduce((sum, p, i) => sum + distance(points[i], p), 0) / 2;
  for (let i = 1; i < points.length; i++) {
    const p = points[i - 1], q = points[i], length = distance(p, q);
    if (remaining <= length && length) return point(p.x + (q.x - p.x) * remaining / length, p.y + (q.y - p.y) * remaining / length);
    remaining -= length;
  }
  return points[0];
}

// Keep ports facing outward. Reduce the exit length in a narrow gap.
function clearExit(port, box, other, obstacles) {
  let exit = exitPoint(port, box, other, 12);
  const horizontal = exit.y === port.y, along = horizontal ? "x" : "y";
  const size = horizontal ? "w" : "h";
  const sign = Math.sign(exit[along] - port[along]);
  for (const obstacle of obstacles) {
    if (!crosses(port, exit, obstacle)) continue;
    const near = obstacle[along] + (sign < 0 ? obstacle[size] : 0);
    if ((near - port[along]) * sign > 0) exit = { ...exit, [along]: (near + port[along]) / 2 };
  }
  return exit;
}

export function routedLegs(start, end, source, target, obstacles, waypoints) {
  if (!waypoints.length) {
    const simple = orthogonalPoints(start, end, source, target);
    if (!obstacles.some(box => simple.some((q, i) => i && crosses(simple[i-1], q, box)))) return [simple];
  }
  const a = clearExit(start, source, target, obstacles), b = clearExit(end, target, source, obstacles);
  const points = [a, ...waypoints, b];
  const ports = [source, target].filter(Boolean);
  return points.slice(1).map((next, index) => {
    const prev = points[index];
    const boxes = obstacles.map(box => {
      // Only shrink the clearance if a pinned point is in the margin.
      const margin = box.margin;
      const inMargin = p => margin && p.x > margin.x && p.x < margin.x + margin.w && p.y > margin.y && p.y < margin.y + margin.h;
      return inMargin(prev) || inMargin(next) ? box : margin || box;
    });
    // Overlapping margins can seal a real gap. Retry against the actual card edges.
    const path = routeLeg(prev, next, [...ports, ...boxes]) || routeLeg(prev, next, [...ports, ...obstacles])
      || simplify([prev, { x: next.x, y: prev.y }, next]);
    if (!index) path.unshift(start);
    if (index === points.length - 2) path.push(end);
    return simplify(path);
  });
}
