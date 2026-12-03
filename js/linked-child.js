import { commit, getNode, newNode, snapshot, state } from "./state.js";
import { newEdge } from "./connections.js";
import { isEffectivelyHidden, isEffectivelyLocked } from "./item-tree.js";
import { visualBounds } from "./groups.js";
import { rectsIntersect } from "./utils.js";

function placeBelow(parent, child) {
  const source = visualBounds(parent);
  const occupied = state.board.nodes.filter((node) => !isEffectivelyHidden(node)).map(visualBounds);
  const grid = state.board.settings.gridSnap ? state.board.settings.gridSize || 22 : 1;
  const snap = (value) => Math.round(value / grid) * grid;
  const gap = 48;
  const center = source.x + (source.w - child.w) / 2;
  child.y = Math.ceil((source.y + source.h + gap) / grid) * grid;
  // Keep siblings on the same row. Skip occupied stretches, including wide image cards.
  child.x = snap(center);
  for (const box of occupied.sort((a, b) => a.x - b.x)) {
    const padded = { x: box.x - gap, y: box.y - 12, w: box.w + gap * 2, h: box.h + 24 };
    if (rectsIntersect(child, padded)) child.x = Math.ceil((padded.x + padded.w) / grid) * grid;
  }
}
export function addLinkedChild(parentId, drop = null, side = "s", fromOffset = .5) {
  const parent = getNode(parentId);
  if (!parent || isEffectivelyHidden(parent) || isEffectivelyLocked(parent)) return null;
  const child = newNode({ type: "text", groupId: parent.groupId, color: parent.color });
  const opposite = { n: "s", s: "n", w: "e", e: "w" }[side];
  if (drop) {
    child.groupId = drop.groupId ?? parent.groupId;
    // Put the receiving port exactly where the pointer was released.
    child.x = drop.x - (opposite === "w" ? 0 : opposite === "e" ? child.w : child.w / 2);
    child.y = drop.y - (opposite === "n" ? 0 : opposite === "s" ? child.h : child.h / 2);
  } else placeBelow(parent, child);
  snapshot("Add linked child");
  state.board.nodes.push(child);
  state.board.edges.push({ ...newEdge(parent.id, child.id, side, opposite), fromOffset });
  state.selected = new Set([child.id]); state.selectedEdge = null;
  commit("linked-child", false);
  return child;
}
