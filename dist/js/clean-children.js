import { directChildren } from "./skill-tree.js";
import { visualBounds } from "./groups.js";
import { isEffectivelyHidden, isEffectivelyLocked } from "./item-tree.js";
import { commit, snapshot, state } from "./state.js";
import { rectsIntersect } from "./utils.js";

const movable = node => !node.axisBinding && !isEffectivelyLocked(node);
export const canCleanChildren = root => directChildren(root).some(({ node }) => movable(node));

export function cleanChildren(rootId) {
  const board = state.board;
  const root = board.nodes.find(node => node.id === rootId);
  if (!root || isEffectivelyHidden(root) || isEffectivelyLocked(root)) return 0;
  const children = directChildren(rootId).filter(({ node }) => movable(node));
  if (!children.length) return 0;
  const moving = new Set(children.map(({ node }) => node.id));
  const occupied = board.nodes.filter(node => !moving.has(node.id) && !isEffectivelyHidden(node)).map(visualBounds);
  const source = visualBounds(root);
  const grid = board.settings.gridSnap ? Math.max(1, Number(board.settings.gridSize) || 22) : 1;
  const gap = 32;
  const moves = [];

  // Each port keeps its own row or column. Existing positions define sibling order.
  for (const side of ["s", "n", "e", "w"]) {
    const row = side === "s" || side === "n";
    const along = row ? "x" : "y", across = row ? "y" : "x";
    const length = row ? "w" : "h", depth = row ? "h" : "w";
    const siblings = children.filter(entry => entry.side === side).map(({ node }) => ({ node, box: visualBounds(node) }));
    const center = box => box[along] + box[length] / 2;
    siblings.sort((a, b) => center(a.box) - center(b.box));
    const span = siblings.reduce((sum, { box }) => sum + box[length], 0) + gap * (siblings.length - 1);
    let cursor = center(source) - span / 2;
    for (const { node, box } of siblings) {
      const target = { ...box };
      const forward = side === "s" || side === "e";
      const edge = forward ? source[across] + source[depth] + gap : source[across] - gap - box[depth];
      // Snap node origins even when their rotated visual bounds have fractional edges.
      const snap = (axis, value, round) => {
        const offset = box[axis] - node[axis];
        return round((value - offset) / grid) * grid + offset;
      };
      target[across] = snap(across, edge, forward ? Math.ceil : Math.floor);
      const snapAlong = value => snap(along, value, Math.ceil);
      target[along] = snapAlong(cursor);
      const blockers = occupied.filter(b => b[across] < target[across] + target[depth] && b[across] + b[depth] > target[across])
        .sort((a, b) => a[along] - b[along]);
      for (const obstacle of blockers) {
        if (rectsIntersect(target, obstacle)) target[along] = snapAlong(obstacle[along] + obstacle[length] + gap);
      }
      occupied.push(target);
      cursor = target[along] + box[length] + gap;
      const x = node.x + target.x - box.x, y = node.y + target.y - box.y;
      if (Math.abs(x - node.x) > .001 || Math.abs(y - node.y) > .001) moves.push({ node, x, y });
    }
  }
  if (moves.length) {
    snapshot("Clean up children");
    for (const { node, x, y } of moves) Object.assign(node, { x, y });
    commit("clean-children", false);
  }
  return moves.length;
}
