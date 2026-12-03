import { effectivePathType } from "./appearance.js";
import { isEffectivelyHidden } from "./item-tree.js";
import { anchorPoint, pathGeometry } from "./path-geometry.js";
import { cardBox, routingIndex } from "./route-index.js";
import { boundsOf } from "./utils.js";

const routes = new WeakMap();
const sameList = (a,b) => a.length === b.length && a.every((entry,i) => entry === b[i]);
const encloses = (a,b) => a.x <= b.x && a.y <= b.y && a.x+a.w >= b.x+b.w && a.y+a.h >= b.y+b.h;

export function edgeScene(board) {
  const nodes = new Map(board.nodes.filter(n => !isEffectivelyHidden(n)).map(n => [n.id, n]));
  let index;
  function obstacles(type, fromId, toId, area) {
    if (type !== "orthogonal") return [];
    index ??= routingIndex(nodes.values());
    return index(area, fromId, toId);
  }
  function geometry(edge) {
    const from = nodes.get(edge.from), to = nodes.get(edge.to);
    if (!from || !to || edge.hidden) return null;
    const type = effectivePathType(edge, board.settings);
    const start = anchorPoint(from, edge.fromAnchor, edge.fromOffset), end = anchorPoint(to, edge.toAnchor, edge.toOffset);
    if (![start.x, start.y, end.x, end.y].every(Number.isFinite)) return null;
    if (type !== "orthogonal") return { start, end, ...pathGeometry(start, end, type, null, null, [], edge.waypoints) };

    const source = cardBox(from), target = cardBox(to), pins = edge.waypoints || [];
    const signature = [source, target, start.x, start.y, start.normal.x, start.normal.y,
      end.x, end.y, end.normal.x, end.normal.y, ...pins.flatMap(p => [p.x,p.y])];
    const previous = routes.get(edge);
    let area = boundsOf([source, target, ...pins], 24);
    if (previous && sameList(signature, previous.signature)) {
      const local = obstacles(type, from.id, to.id, previous.area);
      if (sameList(local, previous.local)) return previous.result;
    }
    // A detour can leave the original search area. Include obstacles there before accepting it.
    while (true) {
      const local = obstacles(type, from.id, to.id, area);
      const result = { start, end, ...pathGeometry(start, end, type, source, target, local, pins) };
      const extent = boundsOf(result.points);
      if (![extent.x, extent.y, extent.w, extent.h, area.x, area.y, area.w, area.h].every(Number.isFinite)) return null;
      if (encloses(area, extent)) {
        routes.set(edge, { area, local, signature, result });
        return result;
      }
      area = boundsOf([area, extent], 16);
    }
  }
  return { geometry, obstacles };
}
