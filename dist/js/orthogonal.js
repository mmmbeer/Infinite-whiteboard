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

function crosses(a, b, box) {
  if (a.y === b.y) return a.y > box.y && a.y < box.y + box.h && Math.max(a.x, b.x) > box.x && Math.min(a.x, b.x) < box.x + box.w;
  return a.x > box.x && a.x < box.x + box.w && Math.max(a.y, b.y) > box.y && Math.min(a.y, b.y) < box.y + box.h;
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
