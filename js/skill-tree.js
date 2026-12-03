import { commit, snapshot, state } from "./state.js";
import { isEffectivelyHidden, isEffectivelyLocked } from "./item-tree.js";
import { visualBounds } from "./groups.js";
import { rectsIntersect } from "./utils.js";

function graph(board, limit) {
  const nodes = new Map(board.nodes.filter(node => (!limit || limit.has(node.id)) && !isEffectivelyHidden(node)).map(node => [node.id, node]));
  const outgoing = new Map(), incoming = new Map();
  for (const id of nodes.keys()) { outgoing.set(id, []); incoming.set(id, []); }
  const add = (from, to, edge) => {
    outgoing.get(from).push({ id: to, edge });
    incoming.get(to).push({ id: from, edge });
  };
  for (const edge of board.edges) {
    if (edge.hidden || !nodes.has(edge.from) || !nodes.has(edge.to)) continue;
    if (edge.direction !== "backward") add(edge.from, edge.to, edge.id);
    if (["backward", "both"].includes(edge.direction)) add(edge.to, edge.from, edge.id);
  }
  return { nodes, outgoing, incoming };
}

export function prerequisites(root) {
  const { incoming } = graph(state.board);
  const nodes = new Set(), edges = new Set(), stack = [root];
  while (stack.length) {
    const id = stack.pop();
    if (nodes.has(id)) continue;
    nodes.add(id);
    for (const parent of incoming.get(id) || []) { edges.add(parent.edge); stack.push(parent.id); }
  }
  return { nodes, edges };
}

let highlight = null;
export function activeSkill() {
  if (highlight && (highlight.board !== state.board || state.selected.size !== 1 || !state.selected.has(highlight.id))) highlight = null;
  return highlight?.id;
}
export function togglePrerequisites(id) {
  highlight = activeSkill() === id ? null : { board: state.board, id };
}

// Reverse DFS finishing order keeps parents before children in a DAG. Back edges
// in a cycle retain their paths on the board without introducing extra levels.
function traversal(starts, outgoing) {
  const seen = new Set(), finished = [];
  for (const root of starts) {
    if (seen.has(root)) continue;
    const stack = [{id: root, next: 0}];
    seen.add(root);
    while (stack.length) {
      const top = stack.at(-1), links = outgoing.get(top.id);
      if (top.next === links.length) { finished.push(stack.pop().id); continue; }
      const id = links[top.next++].id;
      if (!seen.has(id)) { seen.add(id); stack.push({id, next: 0}); }
    }
  }
  return finished.reverse();
}

export function arrangeTree(ids = state.selected) {
  const { nodes, outgoing, incoming } = graph(state.board, ids.size > 1 ? ids : null);
  const selected = [...ids].filter(id => nodes.has(id));
  if (!selected.length) return 0;
  const roots = selected.filter(id => !incoming.get(id).length);
  const order = traversal([...roots, ...selected], outgoing);
  if (order.length < 2 || !order.some(id => outgoing.get(id).length)) return 0;

  const levels = new Map(), parents = new Map(), children = new Map();
  const heights = [], measured = new Map(), spans = new Map();
  const horizontalGap = 48, verticalGap = 76;
  for (const id of order) {
    const depth = levels.get(id) || 0;
    levels.set(id, depth); children.set(id, []);
    const box = visualBounds(nodes.get(id)); measured.set(id, box);
    heights[depth] = Math.max(heights[depth] || 0, box.h);
    for (const link of outgoing.get(id)) {
      if (children.has(link.id) || (levels.get(link.id) || 0) >= depth + 1) continue;
      levels.set(link.id, depth + 1); parents.set(link.id, id);
    }
  }
  for (const [id, parent] of parents) children.get(parent).push(id);
  function childSpan(id) {
    const kids = children.get(id);
    return kids.reduce((sum, kid) => sum + spans.get(kid), 0) + Math.max(0, kids.length - 1) * horizontalGap;
  }
  for (const id of order.slice().reverse()) spans.set(id, Math.max(measured.get(id).w, childSpan(id)));
  const root = order.find(id => !parents.has(id));
  const anchor = measured.get(root);
  const rows = [anchor.y];
  for (let i = 1; i < heights.length; i++) rows.push(rows[i - 1] + heights[i - 1] + verticalGap);
  const fixed = id => id === root || isEffectivelyLocked(nodes.get(id)) || Boolean(nodes.get(id).axisBinding);
  const occupied = order.filter(fixed).map(id => measured.get(id));
  const left = new Map(), changes = [];
  let nextRoot = anchor.x + (anchor.w - spans.get(root)) / 2;
  for (const id of order) {
    if (!parents.has(id)) { left.set(id, nextRoot); nextRoot += spans.get(id) + horizontalGap; }
    const node = nodes.get(id), box = measured.get(id);
    let x = left.get(id) + (spans.get(id) - box.w) / 2;
    const y = rows[levels.get(id)];
    if (!fixed(id)) {
      // A locked or timeline-bound card may occupy a different row than its logical level.
      const blockers = occupied.filter(b => b.y < y + box.h && b.y + b.h > y).sort((a, b) => a.x - b.x);
      for (const other of blockers) if (rectsIntersect({x, y, w: box.w, h: box.h}, other)) x = other.x + other.w + horizontalGap;
      occupied.push({x, y, w: box.w, h: box.h});
      if (box.x !== x || box.y !== y) changes.push({node, x: node.x + x - box.x, y: node.y + y - box.y});
    }
    let childX = left.get(id) + (spans.get(id) - childSpan(id)) / 2;
    for (const kid of children.get(id)) { left.set(kid, childX); childX += spans.get(kid) + horizontalGap; }
  }
  if (changes.length) {
    snapshot("Arrange as tree");
    for (const { node, x, y } of changes) Object.assign(node, { x, y });
    commit("arrange-tree", false);
  }
  return order.length;
}
