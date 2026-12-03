import { pathLabel } from "./path-label.js";
import { stackRank } from "./layer-order.js";
import { paletteFor } from "./appearance.js";
import { state, getNode, commit, snapshot } from "./state.js";
import { uid, escapeHtml } from "./utils.js";
import { isEffectivelyHidden, isEffectivelyLocked } from "./item-tree.js";
import { edgeScene } from "./edge-scene.js";
import { linePatterns, pathGeometry } from "./path-geometry.js";

export function renderEdges(svg, preview = null, editing = null) {
  const connectionType = state.board.settings?.connectionType || "curved";
  const marker = `<defs><marker id="arrow" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse"><path d="M 0 0 L 10 5 L 0 10 z" fill="context-stroke" /></marker></defs>`;
  const scene = edgeScene(state.board);
  let selectedGeometry = null;
  const html = state.board.edges.map((edge, index) => {
    if (preview?.edgeId === edge.id) return "";
    const geometry = scene.geometry(editing?.id === edge.id ? editing : edge);
    if (!geometry) return "";
    if (state.selectedEdge === edge.id) selectedGeometry = geometry;
    const path = geometry.d;
    let label = "";
    if (edge.label) {
      const { guide, value } = pathLabel(edge,geometry);
      label = `<defs><path id="edge-label-${index}" d="${guide.labelD}"/></defs><text class="edge-label" dy="-4" text-anchor="middle" style="fill:${escapeHtml(edge.color || "#cbd2d0")}"><textPath href="#edge-label-${index}" startOffset="50%">${escapeHtml(value)}</textPath></text>`;
    }
    const direction = edge.direction || "forward"; const markers = `${["backward", "both"].includes(direction) ? `marker-start="url(#arrow)"` : ""} ${["forward", "both"].includes(direction) ? `marker-end="url(#arrow)"` : ""}`;
    return `<svg class="edge-surface" style="z-index:${stackRank(state.board, edge.id)}"><g data-edge="${escapeHtml(edge.id)}" class="edge-group ${edge.locked ? "locked" : ""}"><path class="edge-hit" d="${path}"/><path class="edge edge-${linePatterns[edge.style] ? edge.style : "solid"} ${state.selectedEdge === edge.id ? "selected" : ""}" style="--edge-color:${escapeHtml(edge.color || "#cbd2d0")}" stroke-dasharray="${(linePatterns[edge.style] || []).join(" ") || "none"}" d="${path}" ${markers}/>${label}</g></svg>`;
  }).join("");
  const previewHtml = preview ? `<path class="edge preview-edge" d="${pathGeometry(preview.start, preview.end, preview.type || connectionType, preview.sourceBox, preview.targetBox, scene.obstacles(preview.type || connectionType, preview.fromId, preview.toId), preview.waypoints).d}" marker-end="url(#arrow)"/>` : "";
  svg.innerHTML = `<svg class="edge-defs">${marker}</svg>` + html +
    (previewHtml ? `<svg class="edge-surface path-preview">${previewHtml}</svg>` : "");
  return selectedGeometry;
}

export function newEdge(from, to, fromAnchor = "e", toAnchor = "w") {
  return { id: uid("edge"), from, to, fromAnchor, toAnchor, waypoints: [], label: "", category: "", tags: [], color: paletteFor(state.board?.settings).colors[1], style: "solid", direction: "forward", connectionType: "inherit", locked: false, hidden: false };
}

export function duplicatePath(candidate, edges = state.board.edges) {
  return edges.some((edge) => edge.id !== candidate.id
    && ["from", "to", "fromAnchor", "toAnchor"].every((key) => edge[key] === candidate[key])
    && ["fromOffset", "toOffset"].every((key) => (edge[key] ?? .5) === (candidate[key] ?? .5)));
}

export function createEdge(from, to, fromAnchor = "e", toAnchor = "w", toOffset = .5, fromOffset = .5) {
  const edge = { ...newEdge(from, to, fromAnchor, toAnchor), toOffset, fromOffset };
  if (from === to || duplicatePath(edge)) return null;
  snapshot();
  state.board.edges.push(edge);
  commit("edges", false);
  return edge;
}

export function redirectEndpoint(edge, end, target) {
  if (!edge || edge.locked || !["from", "to"].includes(end)) return false;
  const node = getNode(target.nodeId);
  if (!node || isEffectivelyLocked(node) || isEffectivelyHidden(node) || node.id === edge[end === "from" ? "to" : "from"]) return false;
  const changes = { [end]: node.id, [end + "Anchor"]: target.anchor, [end + "Offset"]: target.offset ?? .5 };
  if (duplicatePath({ ...edge, ...changes }) || Object.entries(changes).every(([key, value]) => (edge[key] ?? .5) === value)) return false;
  snapshot();
  Object.assign(edge, changes);
  commit("redirect-path", false);
  return true;
}

export function bindEdgeInteractions(svg, onSelect, shouldPan = () => false) {
  svg.addEventListener("pointerdown", (event) => {
    if (event.button !== 0 || shouldPan(event)) return;
    const group = event.target.closest("[data-edge]");
    if (!group) return;
    const edge = state.board.edges.find((item) => item.id === group.dataset.edge); if (isEffectivelyLocked(edge)) return;
    event.stopPropagation();
    state.selected.clear(); state.selectedEdge = group.dataset.edge;
    onSelect();
  });
}
