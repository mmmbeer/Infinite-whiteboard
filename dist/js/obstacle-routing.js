// Search only the rectangles that block a candidate. Most connectors need no grid.
const length = (a, b) => Math.abs(b.x - a.x) + Math.abs(b.y - a.y);
const inside = (p, b) => p.x > b.x && p.x < b.x + b.w && p.y > b.y && p.y < b.y + b.h;

export function crosses(a, b, box) {
  if (a.y === b.y) return a.y > box.y && a.y < box.y + box.h && Math.max(a.x, b.x) > box.x && Math.min(a.x, b.x) < box.x + box.w;
  return a.x > box.x && a.x < box.x + box.w && Math.max(a.y, b.y) > box.y && Math.min(a.y, b.y) < box.y + box.h;
}

export function simplify(points) {
  const result = [];
  for (const p of points) {
    const last = result.at(-1), prev = result.at(-2);
    if (last && !length(last, p)) continue;
    if (prev && (prev.x === last.x && last.x === p.x || prev.y === last.y && last.y === p.y) &&
        length(prev, p) === length(prev, last) + length(last, p)) result.pop();
    result.push(p);
  }
  return result;
}

class Frontier {
  items = [];
  push(entry) {
    const heap = this.items;
    let i = heap.length;
    while (i > 0) {
      const parent = (i - 1) >> 1;
      if (heap[parent].priority <= entry.priority) break;
      heap[i] = heap[parent]; i = parent;
    }
    heap[i] = entry;
  }
  pop() {
    const heap = this.items, first = heap[0], tail = heap.pop();
    if (heap.length) {
      let i = 0;
      while (i * 2 + 1 < heap.length) {
        let child = i * 2 + 1;
        if (child + 1 < heap.length && heap[child + 1].priority < heap[child].priority) child++;
        if (tail.priority <= heap[child].priority) break;
        heap[i] = heap[child]; i = child;
      }
      heap[i] = tail;
    }
    return first;
  }
}

function searchGrid(a, b, boxes) {
  const xs = new Set([a.x, b.x]), ys = new Set([a.y, b.y]);
  for (const box of boxes) {
    xs.add(box.x); xs.add(box.x + box.w);
    ys.add(box.y); ys.add(box.y + box.h);
  }
  const x = [...xs].sort((a,b) => a-b), y = [...ys].sort((a,b) => a-b);
  const start = { col: x.indexOf(a.x), row: y.indexOf(a.y), dir: 0, point: a, cost: 0, priority: length(a,b) };
  const frontier = new Frontier(), distances = new Map();
  frontier.push(start);
  while (frontier.items.length) {
    const curr = frontier.pop();
    if (curr.cost > distances.get(curr.key)) continue;
    if (!length(curr.point, b)) {
      const path = [];
      for (let step = curr; step; step = step.parent) path.push(step.point);
      return simplify(path.reverse());
    }
    for (const [dx, dy] of [[1,0],[0,1],[-1,0],[0,-1]]) {
      const col = curr.col + dx, row = curr.row + dy;
      if (col < 0 || col >= x.length || row < 0 || row >= y.length) continue;
      const dir = dx ? 1 : 2, point = { x: x[col], y: y[row] };
      const key = (row * x.length + col) * 2 + dir;
      const cost = curr.cost + length(curr.point, point) + (curr.dir && curr.dir !== dir ? 8 : 0);
      if (cost >= (distances.get(key) ?? Infinity) || boxes.some(box => crosses(curr.point, point, box))) continue;
      distances.set(key, cost);
      frontier.push({ col, row, dir, key, point, cost, priority: cost + length(point,b), parent: curr });
    }
  }
  return null;
}

export function routeLeg(a, b, obstacles) {
  const boxes = obstacles.filter(box => !inside(a, box) && !inside(b, box));
  const blockers = path => boxes.filter(box => path.some((q, i) => i && crosses(path[i-1], q, box)));
  const relevant = new Set();
  for (const corner of [{ x: b.x, y: a.y }, { x: a.x, y: b.y }]) {
    const path = simplify([a, corner, b]);
    const hits = blockers(path);
    if (!hits.length) return path;
    hits.forEach(box => relevant.add(box));
  }
  while (true) {
    const path = searchGrid(a, b, [...relevant]);
    if (!path) return null;
    const hits = blockers(path);
    if (!hits.length) return path;
    hits.forEach(box => relevant.add(box));
  }
}
