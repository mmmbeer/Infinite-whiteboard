import { reorderLayerSelection } from "./layer-actions.js";
import { trackWaypointTranslations } from "./waypoint-data.js";
import { settleAxisBindings } from "./axis-bindings.js";
import { commit, snapshot, state } from "./state.js";
import { descendantGroupIds, getGroup, getItem, groupContents, isEffectivelyLocked, selectedItems, topLevelSelection } from "./item-tree.js";

export function translateItem(item, dx, dy, moved = new Set()) {
  if (!item || moved.has(item.id)) return;
  moved.add(item.id); item.x += dx; item.y += dy;
  if (!state.board.groups.includes(item)) return;
  const contents = groupContents(item.id);
  contents.groups.forEach((group) => {
    if (moved.has(group.id)) return;
    moved.add(group.id); group.x += dx; group.y += dy;
  });
  contents.nodes.forEach((node) => {
    if (moved.has(node.id)) return;
    moved.add(node.id); node.x += dx; node.y += dy;
  });
}

export function translateSelection(dx, dy) {
  const items = topLevelSelection().filter((item) => !isEffectivelyLocked(item));
  if (!items.length || (!dx && !dy)) return 0;
  const moveWaypoints = trackWaypointTranslations(state.board);
  snapshot(); const moved = new Set(); items.forEach((item) => translateItem(item, dx, dy, moved));
  settleAxisBindings(moved);
  moveWaypoints();
  commit("move", false); return items.length;
}

export function setSelectedState(key, value) {
  const items = selectedItems({ includeHidden: true });
  if (!items.length || !["locked", "hidden"].includes(key)) return 0;
  snapshot(); items.forEach((item) => { item[key] = value; });
  if (key === "hidden" && value) state.selected.clear();
  commit(key, false); return items.length;
}

export function toggleSelectedState(key) {
  const items = selectedItems({ includeHidden: true });
  const next = !items.length ? false : !items.every((item) => item[key]);
  return setSelectedState(key, next);
}

export function reorderSelected(direction) {
  const ids = new Set(state.selected);
  if (state.selectedEdge) ids.add(state.selectedEdge);
  for (const group of state.board.groups.filter(group => ids.has(group.id))) {
    const contents = groupContents(group.id);
    for (const item of [...contents.nodes, ...contents.groups]) ids.add(item.id);
  }
  for (const id of ids) if (isEffectivelyLocked(getItem(id))) ids.delete(id);
  return reorderLayerSelection(ids, direction);
}

export function toggleGroupCollapse(groupId) {
  const group = getGroup(groupId); if (!group) return false;
  snapshot(); group.collapsed = !group.collapsed;
  if (group.collapsed) {
    const hiddenIds = descendantGroupIds(group.id); hiddenIds.add(group.id);
    [...state.selected].forEach((id) => {
      const item = getItem(id);
      if ((state.board.nodes.includes(item) && hiddenIds.has(item.groupId)) || (state.board.groups.includes(item) && hiddenIds.has(item.parentId))) state.selected.delete(id);
    });
  }
  commit("group-collapse", false); return group.collapsed;
}
