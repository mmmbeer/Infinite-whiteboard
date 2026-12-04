import { stackRank } from "./layer-order.js";
import { drawPathLabel } from "./path-label.js";
import { drawFreeText, isFreeText } from "./free-text.js";
import { drawingPath, isDrawing, isOutline } from "./drawing.js";
import { drawGlyph, validIcon } from "./board-icons.js";
import { edgeScene } from "./edge-scene.js";
import { assetDb } from "./database.js";
import { visibleGroups, visualBounds } from "./groups.js";
import { state } from "./state.js";
import { boundsOf, downloadBlob, safeName } from "./utils.js";
import { isEffectivelyHidden } from "./item-tree.js";
import { timelineBounds, laneLayout } from "./timeline.js";
import { axisTicks } from "./axes.js";
import { effectiveNodeStyle, frameAppearance } from "./appearance.js";
import { linePatterns } from "./path-geometry.js";

function wrapText(context, text, x, y, maxWidth, lineHeight, maxLines = 12) {
  const words = String(text || "").replace(/[#*_`>-]/g, " ").split(/\s+/);
  let line = ""; let lines = 0;
  for (const word of words) {
    const candidate = `${line} ${word}`.trim();
    if (context.measureText(candidate).width > maxWidth && line) {
      context.fillText(line, x, y); y += lineHeight; lines += 1; line = word;
      if (lines >= maxLines) return y;
    } else line = candidate;
  }
  if (line && lines < maxLines) context.fillText(line, x, y);
  return y + lineHeight;
}

async function loadAssetImage(assetId) {
  const asset = await assetDb.get(assetId); if (!asset?.blob) return null;
  const bitmap = await createImageBitmap(asset.blob).catch(() => null); return bitmap;
}

function drawFrameBody(ctx, group, style) {
  const { w, h } = group;
  if (group.collapsed) {
    if (style.id !== "label") {
      ctx.beginPath(); ctx.moveTo(0, .5); ctx.lineTo(w, .5); ctx.stroke();
    }
    return;
  }
  if (style.tint) {
    ctx.beginPath(); ctx.roundRect(0, 0, w, h, style.radius);
    ctx.save(); ctx.globalAlpha *= style.tint / 100; ctx.fill(); ctx.restore();
  }
  if (!style.width) return;
  const double = style.line === "double";
  ctx.lineWidth = double ? style.width / 3 : style.width;
  if (style.line === "dashed") ctx.setLineDash([3, 3]);
  if (style.line === "dotted") { ctx.setLineDash([0, 2]); ctx.lineCap = "round"; }
  const half = ctx.lineWidth / 2;
  for (const inset of double ? [half, style.width - half] : [half]) {
    ctx.beginPath();
    ctx.roundRect(inset, inset, Math.max(0, w - 2 * inset), Math.max(0, h - 2 * inset), Math.max(0, style.radius - inset));
    ctx.stroke();
  }
}

function drawGroup(ctx, group) {
  ctx.save();
  const h = group.collapsed ? 1 : group.h;
  ctx.translate(group.x + group.w / 2, group.y + h / 2);
  ctx.rotate((group.rotation || 0) * Math.PI / 180);
  ctx.translate(-group.w / 2, -h / 2);
  const color = group.color || "#cbd2d0";
  ctx.fillStyle = color;
  ctx.strokeStyle = `color-mix(in srgb, ${color} 62%, white)`;
  drawFrameBody(ctx, group, frameAppearance(group));
  ctx.font = "700 13px system-ui";
  drawGlyph(ctx, group.icon, 12, -22, 14);
  ctx.fillText(`${group.collapsed ? "▸ " : ""}${group.title}`, validIcon(group.icon) ? 32 : 12, -10);
  ctx.restore();
}

function drawAxis(ctx, axis) {
  ctx.save(); ctx.strokeStyle = axis.color; ctx.fillStyle = axis.color; ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(axis.x, axis.y); ctx.lineTo(axis.x + (axis.orientation === "x" ? axis.length : 0), axis.y + (axis.orientation === "y" ? axis.length : 0)); ctx.stroke(); ctx.font = "700 12px system-ui"; ctx.fillText(axis.label, axis.x, axis.y - 14);
  if (axis.mode === "date") {
    for (const lane of laneLayout(axis, state.board.nodes)) {
      const horizontal = axis.orientation === "x";
      const x = axis.x + (horizontal ? 0 : lane.offset - 10), y = axis.y + (horizontal ? lane.offset - 10 : 0);
      ctx.save(); ctx.setLineDash([5, 4]); ctx.lineWidth = 1; ctx.beginPath(); ctx.moveTo(x, y);
      ctx.lineTo(x + (horizontal ? axis.length : 0), y + (horizontal ? 0 : axis.length)); ctx.stroke(); ctx.restore();
      ctx.fillText(lane.name, x + 4, y - 4);
    }
  }
  axisTicks(axis, ctx.getTransform().a).forEach((tick) => { const x = axis.x + (axis.orientation === "x" ? axis.length * tick.ratio : 0); const y = axis.y + (axis.orientation === "y" ? axis.length * tick.ratio : 0); ctx.beginPath(); ctx.moveTo(x - (axis.orientation === "y" ? 6 : 0), y - (axis.orientation === "x" ? 6 : 0)); ctx.lineTo(x + (axis.orientation === "y" ? 6 : 0), y + (axis.orientation === "x" ? 6 : 0)); ctx.stroke(); ctx.font = "11px system-ui"; ctx.fillText(tick.value, x + 8, y + 18); }); ctx.restore();
}

function drawArrow(ctx, tip, previous, color) {
  const angle = Math.atan2(tip[1] - previous[1], tip[0] - previous[0]); const size = 9;
  ctx.save(); ctx.fillStyle = color; ctx.beginPath(); ctx.moveTo(tip[0], tip[1]); ctx.lineTo(tip[0] - size * Math.cos(angle - .48), tip[1] - size * Math.sin(angle - .48)); ctx.lineTo(tip[0] - size * Math.cos(angle + .48), tip[1] - size * Math.sin(angle + .48)); ctx.closePath(); ctx.fill(); ctx.restore();
}

function drawEdge(ctx, edge, scene) {
  const geometry = scene.geometry(edge);
  if (!geometry) return;
  const { start: { x: sx, y: sy }, end: { x: ex, y: ey }, d, first, last } = geometry;
  const color = edge.color || "#cbd2d0";
  ctx.save(); ctx.strokeStyle = color; ctx.lineWidth = 2;
  ctx.setLineDash(linePatterns[edge.style] || []);
  if (edge.style === "dotted") ctx.lineCap = "round";
  ctx.stroke(new Path2D(d)); ctx.restore();
  if (["forward", "both"].includes(edge.direction)) drawArrow(ctx, [ex, ey], [last.x, last.y], color);
  if (["backward", "both"].includes(edge.direction)) drawArrow(ctx, [sx, sy], [first.x, first.y], color);
  if (edge.label) return drawPathLabel(ctx,edge,geometry);
}

async function drawItems(ctx) {
  const board = state.board;
  const scene = edgeScene(board);
  const items = [
    ...board.axes.map(item => ({ item, draw: drawAxis })),
    ...visibleGroups().map(item => ({ item, draw: drawGroup })),
    ...board.edges.map(item => ({ item, draw: drawEdge })),
    ...board.nodes.map(item => ({ item })),
  ].sort((a, b) => stackRank(board, a.item.id) - stackRank(board, b.item.id));
  // Read the same card colors and dimensions used by the canvas, including offscreen cards.
  const probe = document.createElement("article");
  probe.className = "board-node";
  probe.style.cssText = "position:fixed;visibility:hidden;pointer-events:none";
  probe.innerHTML = '<header class="node-bar"><span class="node-kind"></span><span class="node-title"></span></header><div class="node-body"><div class="node-text"></div></div>';
  document.body.append(probe);
  try {
    for (const { item, draw } of items) {
      if (isEffectivelyHidden(item)) continue;
      if (draw) { const painting = draw(ctx,item,scene); if (painting) await painting; continue; }
      const node = item;
      const { x, y, w, h } = node;
      const style = effectiveNodeStyle(node, state.board.settings);
      probe.dataset.style = style;
      probe.style.setProperty("--node-color", node.color || "#ff715b");
      const card = getComputedStyle(probe), bar = getComputedStyle(probe.firstElementChild);
      const frameless = style === "frameless";
      let header = frameless ? 0 : Math.min(h, parseFloat(bar.height));
      ctx.save();
      ctx.translate(x + w / 2, y + h / 2);
      ctx.rotate((node.rotation || 0) * Math.PI / 180);
      ctx.translate(-w / 2, -h / 2);
      if (isFreeText(node)) { await drawFreeText(ctx,node); ctx.restore(); continue; }
      if (isDrawing(node)) {
        ctx.strokeStyle = node.color; ctx.lineWidth = 3; ctx.lineJoin = "round"; ctx.lineCap = "round";
        ctx.stroke(new Path2D(drawingPath(node)));
        if (isOutline(node.shape) && node.content) {
          ctx.fillStyle = "#fff"; ctx.font = "600 14px system-ui"; ctx.textAlign = "center"; ctx.textBaseline = "middle";
          ctx.fillText(node.content, w/2, h/2, w * .7);
        }
        ctx.restore(); continue;
      }
      if (node.axisBinding?.laneId) {
        ctx.font = "11px system-ui"; ctx.fillStyle = "#eef1f0";
        ctx.fillText([node.axisBinding.value, node.axisBinding.endDate].filter(Boolean).join(" / "), 0, -3);
      }
      ctx.beginPath(); ctx.roundRect(0, 0, w, h, parseFloat(card.borderRadius) || 0); ctx.clip();
      if (!frameless) {
        ctx.fillStyle = card.backgroundColor; ctx.fill();
        ctx.fillStyle = bar.backgroundColor; ctx.fillRect(0, 0, w, header);
        ctx.strokeStyle = card.borderTopColor; ctx.lineWidth = 2; ctx.stroke();
        ctx.fillStyle = bar.borderBottomColor; ctx.fillRect(0, header - parseFloat(bar.borderBottomWidth), w, parseFloat(bar.borderBottomWidth));
        if (style === "classic" || style === "rail") {
          ctx.fillStyle = node.color; ctx.fillRect(0, 0, style === "rail" ? 5 : 20, style === "rail" ? h : 2);
        }
        if (style === "paper") {
          ctx.fillStyle = node.color; ctx.fillRect(0, 0, w, 4);
          ctx.fillStyle = "#242d26"; ctx.font = "600 19px Georgia";
          const titleX = validIcon(node.icon) ? 32 : 13;
          if (titleX === 32) drawGlyph(ctx, node.icon, 13, 14, 14);
          header = wrapText(ctx, node.title, titleX, 27, w - titleX - 13, 21) - 12;
        } else {
          ctx.fillStyle = getComputedStyle(probe.querySelector(".node-kind")).color; ctx.font = "700 9px monospace";
          ctx.fillText(node.type.toUpperCase(), 9, header / 2 + 4);
          let titleX = 18 + ctx.measureText(node.type.toUpperCase()).width;
          ctx.fillStyle = getComputedStyle(probe.querySelector(".node-title")).color; ctx.font = "650 11px system-ui";
          if (validIcon(node.icon)) { drawGlyph(ctx, node.icon, titleX, (header-14)/2, 14); titleX += 18; }
          ctx.fillText(node.title || "", titleX, header / 2 + 4, Math.max(1, w - titleX - 6));
        }
        if (style === "index") {
          ctx.fillStyle = "#b7cbdd26";
          for (let line = header + 18; line < h; line += 19) ctx.fillRect(0, line, w, 1);
        }
      }
      if (node.type === "image" && h > header) {
        const image = await loadAssetImage(node.assetId);
        if (image) {
          const scale = (frameless ? Math.min : Math.max)(w / image.width, (h - header) / image.height);
          const width = image.width * scale, height = image.height * scale;
          ctx.beginPath(); ctx.rect(0, header, w, h - header); ctx.clip();
          ctx.drawImage(image, (w - width) / 2, header + (h - header - height) / 2, width, height);
          image.close?.();
        }
      } else {
        ctx.fillStyle = getComputedStyle(probe.querySelector(".node-text")).color;
        ctx.font = "12px system-ui"; wrapText(ctx, node.content, 11, header + 21, w - 22, 19, Math.ceil((h - header) / 19));
      }
      if (frameless && validIcon(node.icon)) {
        ctx.fillStyle = "#202623"; ctx.fillRect(4, 4, 22, 22);
        ctx.fillStyle = "#fff"; drawGlyph(ctx, node.icon, 8, 8, 14);
      }
      ctx.restore();
    }
  } finally { probe.remove(); }
}

export async function renderRegion(region, options = {}) {
  const scale = options.scale || Math.min(2, 12000 / Math.max(region.w, region.h, 1));
  const canvas = document.createElement("canvas"); canvas.width = Math.max(1, Math.ceil(region.w * scale)); canvas.height = Math.max(1, Math.ceil(region.h * scale));
  const ctx = canvas.getContext("2d"); ctx.scale(scale, scale); ctx.fillStyle = "#202623"; ctx.fillRect(0, 0, region.w, region.h); ctx.translate(-region.x, -region.y);
  const patternCanvas = document.createElement("canvas"); patternCanvas.width = 24; patternCanvas.height = 24; const pctx = patternCanvas.getContext("2d"); pctx.fillStyle = "rgba(203,210,208,.18)"; pctx.beginPath(); pctx.arc(1, 1, 1, 0, Math.PI * 2); pctx.fill(); ctx.fillStyle = ctx.createPattern(patternCanvas, "repeat"); ctx.fillRect(region.x, region.y, region.w, region.h);
  await drawItems(ctx);
  return new Promise((resolve) => canvas.toBlob(resolve, "image/png", .95));
}

export async function captureRegion(region) {
  if (region.w < 10 || region.h < 10) return;
  const blob = await renderRegion(region); downloadBlob(blob, `${safeName(state.board.title)}-capture.png`); return blob;
}

export function boardBounds() {
  const visible = new Set(state.board.nodes.filter(n => !isEffectivelyHidden(n)).map(n => n.id));
  const pins = state.board.edges.filter(e => !e.hidden && visible.has(e.from) && visible.has(e.to)).flatMap(e => e.waypoints || []);
  return boundsOf([...pins,...state.board.nodes.filter((item) => !isEffectivelyHidden(item)).map(visualBounds), ...state.board.groups.filter((item) => !isEffectivelyHidden(item)).map(group => visualBounds({ ...group, h: group.collapsed ? 1 : group.h })), ...state.board.axes.filter((item) => !isEffectivelyHidden(item)).map((axis) => axis.mode === "date" ? timelineBounds(axis, state.board.nodes) : ({ x: axis.x, y: axis.y, w: axis.orientation === "x" ? axis.length : 150, h: axis.orientation === "y" ? axis.length : 90 }))], 80); }
