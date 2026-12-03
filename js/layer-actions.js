import { commit, snapshot, state } from "./state.js";
import { getItem, isEffectivelyLocked } from "./item-tree.js";
import { insertRelative } from "./layer-order.js";
import { uid } from "./utils.js";

const sameOrder = (a, b) => a.length === b.length && a.every((id, i) => id === b[i]);

function save(layers, reason, active = state.board.activeLayerId) {
  snapshot(reason);
  state.board.layers = layers;
  state.board.activeLayerId = active;
  commit(reason, false);
  return true;
}

export function addLayer(name) {
  const layer = { id: uid("layer"), name: name.trim(), items: [] };
  if (!layer.name) return false;
  return save([...state.board.layers, layer], "Add layer", layer.id);
}

export function renameLayer(id, name) {
  const layer = state.board.layers.find(entry => entry.id === id);
  if (!layer || !name.trim() || layer.name === name.trim()) return false;
  return save(state.board.layers.map(entry => entry === layer ? { ...layer, name: name.trim() } : entry), "Rename layer");
}

export function removeLayer(id) {
  const layers = state.board.layers;
  const index = layers.findIndex(layer => layer.id === id);
  if (index === -1 || layers.length < 2) return false;
  const target = layers[index - 1] || layers[index + 1];
  const items = index ? [...target.items, ...layers[index].items] : [...layers[index].items, ...target.items];
  return save(layers.filter(layer => layer.id !== id).map(layer => layer === target ? { ...layer, items } : layer),
    "Remove layer", state.board.activeLayerId === id ? target.id : state.board.activeLayerId);
}

export function moveLayer(id, neighbor, above) {
  const layers = state.board.layers;
  const byId = new Map(layers.map(layer => [layer.id, layer]));
  if (id === neighbor || !byId.has(id) || !byId.has(neighbor)) return false;
  const order = [...byId.keys()];
  const next = insertRelative(order, id, neighbor, above);
  return !sameOrder(order, next) && save(next.map(key => byId.get(key)), "Reorder layers");
}

export function moveLayerItem(id, destination, neighbor = null, above = true) {
  const layers = state.board.layers;
  const source = layers.find(layer => layer.items.includes(id));
  const target = layers.find(layer => layer.id === destination);
  if (!target || !source || id === neighbor || isEffectivelyLocked(getItem(id))) return false;
  if (neighbor !== null && !target.items.includes(neighbor)) return false;
  const requested = state.selected.has(id) ? state.selected : new Set([id]);
  const moving = layers.flatMap(layer => layer.items.filter(key => requested.has(key) && !isEffectivelyLocked(getItem(key))));
  const moved = new Set(moving);
  if (moved.has(neighbor)) return false;
  let changed = false;
  const next = layers.map(layer => {
    let items = layer.items.filter(key => !moved.has(key));
    if (layer === target) {
      const index = neighbor === null ? items.length : items.indexOf(neighbor) + Number(above);
      items = [...items.slice(0, index), ...moving, ...items.slice(index)];
    }
    if (!sameOrder(items, layer.items)) changed = true;
    return { ...layer, items };
  });
  return changed && save(next, "Move layer items");
}

export function reorderLayerSelection(ids, direction) {
  let changed = 0;
  const layers = state.board.layers.map(layer => {
    const items = layer.items.slice();
    if (direction === "front" || direction === "back") {
      const sign = direction === "front" ? 1 : -1;
      items.sort((a, b) => sign * (Number(ids.has(a)) - Number(ids.has(b))));
    } else {
      const step = direction === "forward" ? 1 : -1;
      for (let i = step === 1 ? items.length - 2 : 1; i >= 0 && i < items.length; i -= step) {
        if (ids.has(items[i]) && i + step >= 0 && i + step < items.length && !ids.has(items[i + step])) {
          [items[i], items[i + step]] = [items[i + step], items[i]];
        }
      }
    }
    if (!sameOrder(items, layer.items)) changed++;
    return { ...layer, items };
  });
  if (changed) save(layers, "Reorder selection");
  return changed;
}
