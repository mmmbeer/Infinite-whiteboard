// Layers and their item IDs are stored back to front. Frame membership stays independent.
export function defaultLayer() { return { id: "layer_default", name: "Layer 1", items: [] }; }

const cachedRanks = new WeakMap();

export function stackRank(board, id) {
  if (!board.layers) return 0;
  let ranks = cachedRanks.get(board.layers);
  if (!ranks) {
    ranks = new Map();
    for (const layer of board.layers) for (const item of layer.items) ranks.set(item, ranks.size + 1);
    cachedRanks.set(board.layers, ranks);
  }
  return ranks.get(id) || 0;
}

export function syncLayerItems(board) {
  const groups = new Map(board.groups.map(g => [g.id, g]));
  const depth = group => {
    const visited = new Set();
    while (groups.has(group.parentId) && !visited.has(group.parentId)) {
      visited.add(group.parentId);
      group = groups.get(group.parentId);
    }
    return visited.size;
  };
  const stacks = [board.axes, board.groups, board.edges, board.nodes];
  const kinds = new Map();
  stacks.forEach((items, kind) => items.forEach(item => kinds.set(item.id, kind)));
  const seen = new Set(), layerIds = new Set(), layers = [];
  for (const layer of Array.isArray(board.layers) ? board.layers : []) {
    if (!layer || typeof layer.id !== "string" || !layer.id || layerIds.has(layer.id)) continue;
    layerIds.add(layer.id);
    const items = [];
    for (const id of Array.isArray(layer.items) ? layer.items : []) {
      if (kinds.has(id) && !seen.has(id)) { items.push(id); seen.add(id); }
    }
    layers.push({ id: layer.id, name: String(layer.name || "Layer"), items });
  }
  if (!layers.length) layers.push(defaultLayer());
  const active = layers.find(layer => layer.id === board.activeLayerId) || layers.at(-1);
  board.activeLayerId = active.id;
  if (seen.size !== kinds.size) {
    // Native default order keeps new frames and paths below cards, including on legacy boards.
    stacks.forEach((items, kind) => {
      const added = items.filter(item => !seen.has(item.id));
      if (!added.length) return;
      if (kind === 1) added.sort((a, b) => depth(a) - depth(b));
      const last = active.items.findLastIndex(id => kinds.get(id) === kind);
      const higher = active.items.findIndex(id => kinds.get(id) > kind);
      let index = last >= 0 ? last + 1 : higher >= 0 ? higher : active.items.length;
      if (kind === 1 && last >= 0) {
        // A new frame wrapping existing frames must sit behind its children.
        const parents = new Set(added.map(group => group.id));
        const child = active.items.findIndex(id => parents.has(groups.get(id)?.parentId));
        if (child >= 0) index = Math.min(index, child);
      }
      active.items = [...active.items.slice(0, index), ...added.map(item => item.id), ...active.items.slice(index)];
    });
  }
  board.layers = layers;
}

// A null neighbor places the moving entry at the front of the destination.
export function insertRelative(items, moving, neighbor, above) {
  const result = items.filter(id => id !== moving);
  const index = neighbor == null ? result.length : result.indexOf(neighbor) + Number(above);
  result.splice(index, 0, moving);
  return result;
}
