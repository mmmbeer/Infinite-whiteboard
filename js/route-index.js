import { visualBounds } from "./groups.js";

const cellSize = 384;
const boxCache = new WeakMap();

export function cardBox(node) {
  const old = boxCache.get(node);
  const { x, y, w, h, rotation } = node;
  if (old && old.x === x && old.y === y && old.w === w && old.h === h && old.rotation === rotation) return old.bounds;
  const bounds = visualBounds(node);
  bounds.id = node.id;
  bounds.margin = { x: bounds.x-8, y: bounds.y-8, w: bounds.w+16, h: bounds.h+16 };
  boxCache.set(node, { x, y, w, h, rotation, bounds });
  return bounds;
}

function cells(area) {
  const left = Math.floor(area.x/cellSize), top = Math.floor(area.y/cellSize);
  const right = Math.floor((area.x+area.w)/cellSize), bottom = Math.floor((area.y+area.h)/cellSize);
  return { left, top, right, bottom, count: [left, top, right, bottom].every(Number.isSafeInteger) ? (right-left+1)*(bottom-top+1) : Infinity };
}

const overlaps = (a,b) => a.x <= b.x+b.w && a.y <= b.y+b.h && a.x+a.w >= b.x && a.y+a.h >= b.y;

export function routingIndex(nodes) {
  const bins = new Map(), large = [], all = [];
  for (const node of nodes) {
    const box = cardBox(node);
    all.push(box);
    const grid = cells(box.margin);
    if (grid.count > 64) { large.push(box); continue; }
    for (let x=grid.left; x<=grid.right; x++) for (let y=grid.top; y<=grid.bottom; y++) {
      const key = x+","+y;
      if (!bins.has(key)) bins.set(key, []);
      bins.get(key).push(box);
    }
  }
  return function query(area, from, to) {
    let candidates = all;
    if (area) {
      const grid = cells(area);
      if (grid.count <= Math.max(16, bins.size)) {
        candidates = new Set(large);
        for (let x=grid.left; x<=grid.right; x++) for (let y=grid.top; y<=grid.bottom; y++) {
          for (const box of bins.get(x+","+y) || []) candidates.add(box);
        }
      }
    }
    return [...candidates].filter(b => b.id !== from && b.id !== to && (!area || overlaps(b.margin, area)));
  };
}
