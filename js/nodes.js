import { stackRank } from "./layer-order.js";
import { isFreeText, renderFreeText } from "./free-text.js";
import { drawingPath, isDrawing, isOutline } from "./drawing.js";
import { glyph } from "./board-icons.js";
import { effectiveNodeStyle } from "./appearance.js";
import { parentNodeIds } from "./skill-tree.js";
import { icon } from "./icons.js";
import { stretchTimelineEvent } from "./timeline-stretch.js";
import { visualBounds } from "./groups.js";
import { assetDb } from "./database.js";
import { renderMarkdown } from "./markdown.js";
import { state, getNode } from "./state.js";
import { $, escapeHtml, rectsIntersect, webUrl } from "./utils.js";
import { isEffectivelyHidden, isEffectivelyLocked } from "./item-tree.js";

const objectUrls = new Map();
const renderedNodeState = new WeakMap();

const mountedAssets = new WeakMap();

function releaseImage(element) {
  const id = mountedAssets.get(element);
  if (!id) return;
  mountedAssets.delete(element);
  const asset = objectUrls.get(id);
  if (--asset.users === 0) {
    objectUrls.delete(id);
    asset.url.then(url => { if (url) URL.revokeObjectURL(url); });
  }
}

function mountImage(element, image, id) {
  if (!id || !image) return;
  let asset = objectUrls.get(id);
  if (!asset) {
    const url = assetDb.get(id).then(record => record?.blob ? URL.createObjectURL(record.blob) : "").catch(() => "");
    asset = { users: 0, url };
    objectUrls.set(id, asset);
  }
  asset.users++;
  mountedAssets.set(element, id);
  asset.url.then(url => { if (url && mountedAssets.get(element) === id) image.src = url; });
}

function bodyHtml(node) {
  if (node.type === "image") return `<img class="node-image" data-asset="${node.assetId}" alt="${escapeHtml(node.description || node.title)}" draggable="false" />`;
  if (node.type === "link") {
    const url = webUrl(node.content);
    if (url) return `<div class="node-text node-markdown"><a href="${escapeHtml(url.href)}" target="_blank" rel="noopener noreferrer">${escapeHtml(node.content)}</a></div>`;
  }
  if (node.type === "markdown") return `<div class="node-text node-markdown">${renderMarkdown(node.content)}</div>`;
  return `<div class="node-text">${escapeHtml(node.content)}</div>`;
}

const directionName = { n: "top", e: "right", s: "bottom", w: "left", nw: "top left", ne: "top right", sw: "bottom left", se: "bottom right" };
const resizeHandles = ["nw", "ne", "se", "sw"].map(handle =>
  `<button type="button" class="node-transform-handle resize-handle" data-resize="${handle}" aria-label="Resize card from ${directionName[handle]}" title="Resize card from ${directionName[handle]}"></button>`).join("");
const rotationHandle = '<button type="button" class="node-transform-handle rotate-handle" aria-label="Rotate card" title="Drag to rotate card (Shift for 15° steps)"></button>';

const cornerAnchors = [["nw", "n", 0], ["ne", "n", 1], ["sw", "s", 0], ["se", "s", 1]]
  .map(([corner, side, offset]) => `<button class="anchor corner-anchor" data-corner="${corner}" data-side="${side}" data-offset="${offset}" aria-label="Connect from ${directionName[corner]} corner" title="Connect from ${directionName[corner]} corner"></button>`).join("");

function contentChanged(element, node) {
  const previous = renderedNodeState.get(element);
  const tags = node.tags?.join("\u001f") || "";
  const dated = Boolean(node.axisBinding?.laneId);
  const next = { smoothing:node.smoothing, shape: node.shape, points: node.points, dated, icon: node.icon, type: node.type, title: node.title, content: node.content, description: node.description, tags, assetId: node.assetId };
  renderedNodeState.set(element, next);
  return !previous || Object.keys(next).some((key) => previous[key] !== next[key]);
}

export function updateNodeFrame(element, node) {
  if (!element || !node) return;
  element.style.width = `${node.w}px`;
  element.style.height = `${node.h}px`;
  element.style.transform = `translate3d(${node.x}px, ${node.y}px, 0) rotate(${node.rotation || 0}deg)`;
  if (isFreeText(node)) renderFreeText(element.querySelector(".lettering"), node);
  if (isDrawing(node)) {
    const svg = element.querySelector(".drawing-art");
    const dimensions = `0 0 ${node.w} ${node.h}`;
    if (svg.getAttribute("viewBox") !== dimensions) {
      svg.setAttribute("viewBox", dimensions);
      const d = drawingPath(node);
      for (const path of svg.querySelectorAll("path")) path.setAttribute("d", d);
    }
  }
  if (node.axisBinding?.laneId) {
    const b = node.axisBinding;
    element.dataset.timeline = state.board.axes.find(axis => axis.id === b.axisId)?.orientation || "x";
    element.classList.toggle("date-range", Boolean(b.endDate));
    const badge = $(".event-date", element);
    const dates = b.endDate ? b.value + " / " + b.endDate : b.value;
    badge.textContent = b.endDate && (node.w < 100 || node.h < 30) ? node.title + " · " + dates : dates;
    badge.title = node.title + " · " + dates;
  } else if (element.dataset.timeline) {
    delete element.dataset.timeline;
    element.classList.remove("date-range");
  }
}

export function renderNodes(layer, region = null, previewAssets = null) {
  const existing = new Map([...layer.children].map((element) => [element.dataset.id, element]));
  const parents = parentNodeIds(state.board);
  let index = 0;
  for (const node of state.board.nodes) {
    if (region && !rectsIntersect(node.rotation ? visualBounds(node) : node, region)) continue;
    if (isEffectivelyHidden(node)) continue;
    let element = existing.get(node.id);
    if (!element) {
      element = document.createElement("article");
      element.className = "board-node";
      element.dataset.id = node.id;
    }
    if (contentChanged(element, node)) {
      releaseImage(element);
      const face = isFreeText(node) ? `<svg class="lettering" role="img" aria-label="${escapeHtml(node.content)}"></svg>` : isDrawing(node)
        ? `<svg class="drawing-art" role="img" aria-label="${escapeHtml(node.title)}"><path class="drawing-hit"/><path class="drawing-line"/></svg>${isOutline(node.shape) && node.content ? `<span class="shape-label">${escapeHtml(node.content)}</span>` : ""}`
        : `<header class="node-bar"><span class="node-kind">${escapeHtml(node.type)}</span>${glyph(node.icon)}<span class="node-title">${escapeHtml(node.title)}</span><span class="node-state"></span><button type="button" class="move-branch" aria-label="Move branch" title="Drag to move this node and its descendants">${icon("Network")}</button><button type="button" class="add-child" aria-label="Add linked child" title="Add linked child">${icon("Plus")}</button></header><div class="node-body">${node.icon ? `<span class="frameless-glyph">${glyph(node.icon)}</span>` : ""}${bodyHtml(node)}${node.tags?.length ? `<div class="node-tags">${node.tags.map((tag) => `<span>${escapeHtml(tag)}</span>`).join("")}</div>` : ""}</div>`;
      element.innerHTML = face + `${["n", "e", "s", "w"].map((anchor) => `<button class="anchor" data-anchor="${anchor}" aria-label="Connect from ${directionName[anchor]}" title="Connect from ${directionName[anchor]}"></button>`).join("")}${cornerAnchors}${node.axisBinding?.laneId ? '<span class="event-date"></span><button class="date-grip" data-stretch="start" title="Drag start date" aria-label="Drag start date"></button><button class="date-grip" data-stretch="end" title="Drag end date" aria-label="Drag end date"></button>' : ""}${resizeHandles}${rotationHandle}`;
      if (node.type === "image") {
        const image = $("img", element);
        if (previewAssets) image.src = previewAssets.get(node.assetId).url;
        else mountImage(element, image, node.assetId);
      }
    }
    element.style.zIndex = stackRank(state.board, node.id);
    element.dataset.style = isFreeText(node) ? "free-text" : isDrawing(node) ? "drawing" : effectiveNodeStyle(node, state.board.settings);
    element.classList.toggle("decision-shape", node.shape === "diamond");
    element.classList.toggle("has-children", parents.has(node.id) && !node.axisBinding);
    updateNodeFrame(element, node);
    element.style.setProperty("--node-color", node.color || "#ff715b");
    element.classList.toggle("selected", state.selected.has(node.id));
    element.classList.toggle("locked", isEffectivelyLocked(node));
    element.classList.toggle("axis-bound", Boolean(node.axisBinding));
    const stateBadge = $(".node-state", element); if (stateBadge) stateBadge.textContent = `${node.axisBinding ? "⇥" : ""}${isEffectivelyLocked(node) ? "▣" : ""}`;
    const at = layer.children[index++];
    if (!at) layer.append(element);
    else if (at !== element) layer.insertBefore(element, at);
    existing.delete(node.id);
  }
  existing.forEach((element) => { releaseImage(element); element.remove(); });
}

export function bindNodeInteractions(layer, canvasApi) {
  layer.addEventListener("pointerdown", (event) => {
    if (event.button !== 0 || canvasApi.shouldPan?.(event)) return;
    const resizeHandle = event.target.closest(".resize-handle");
    const rotateHandle = event.target.closest(".rotate-handle");
    const anchor = event.target.closest(".anchor");
    const element = event.target.closest(".board-node");
    if (!element) return;
    const selectedNode = getNode(element.dataset.id);
    if (isEffectivelyLocked(selectedNode)) return;
    const grip = event.target.closest("[data-stretch]");
    if (grip) return stretchTimelineEvent(event, selectedNode, grip.dataset.stretch, canvasApi);
    if (resizeHandle || rotateHandle) return canvasApi.transformCard(event, selectedNode, resizeHandle?.dataset.resize || "rotate");
    if (anchor) return canvasApi.startConnection(event, element.dataset.id, anchor.dataset.anchor || anchor.dataset.side, null, "to", Number(anchor.dataset.offset ?? .5));
    if (event.target.closest(".add-child")) event.stopPropagation();
  });
  layer.addEventListener("click", (event) => {
    const button = event.target.closest(".add-child");
    if (button) canvasApi.addChild(button.closest(".board-node").dataset.id);
  });
  layer.addEventListener("dblclick", (event) => {
    if (state.tool === "draw") return;
    if (event.target.closest("button,a,input")) return;
    const element = event.target.closest(".board-node");
    if (!element) return;
    const node = getNode(element.dataset.id); if (!isEffectivelyLocked(node)) canvasApi.editNode(node);
  });
}

export function resizeNodeToContent(id, height) {
  const node = getNode(id);
  if (!node) return;
  node.h = Math.max(node.type === "image" ? 120 : 100, Math.min(420, height));
}
