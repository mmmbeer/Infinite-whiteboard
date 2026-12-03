export function validWaypoints(points) {
  return Array.isArray(points) ? points.filter(p => Number.isFinite(p?.x) && Number.isFinite(p?.y)).map(({ x, y }) => ({ x, y })) : [];
}

export function shiftWaypoints(points, dx, dy) {
  return validWaypoints(points).map(({ x, y }) => ({ x: x + dx, y: y + dy }));
}

export function internalWaypoints(board, movedIds) {
  return board.edges.filter(edge => edge.waypoints?.length && movedIds.has(edge.from) && movedIds.has(edge.to));
}

// Arrangement and keyboard moves can move both ends indirectly through a frame or axis.
export function trackWaypointTranslations(board) {
  const edges = board.edges.filter(edge => edge.waypoints?.length);
  if (!edges.length) return () => {};
  const nodes = new Map(board.nodes.map(node => [node.id, node]));
  const before = new Map();
  for (const edge of edges) {
    for (const id of [edge.from, edge.to]) {
      const node = nodes.get(id);
      if (node && !before.has(id)) before.set(id, { x: node.x, y: node.y });
    }
  }
  return () => {
    for (const edge of edges) {
      const from = before.get(edge.from), to = before.get(edge.to);
      if (!from || !to) continue;
      const a = nodes.get(edge.from), b = nodes.get(edge.to);
      const dx = a.x-from.x, dy = a.y-from.y;
      if ((dx || dy) && Math.abs(dx-(b.x-to.x)) < 1e-7 && Math.abs(dy-(b.y-to.y)) < 1e-7)
        edge.waypoints = shiftWaypoints(edge.waypoints, dx, dy);
    }
  };
}
