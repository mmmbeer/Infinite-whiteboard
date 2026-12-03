import { boundsOf } from "./utils.js";

export function minimapBounds(items, visible) {
  const raw = boundsOf([...items, visible]);
  const padding = Math.max(20, Math.max(raw.w, raw.h) * .05);
  return { x: raw.x - padding, y: raw.y - padding, w: raw.w + padding * 2, h: raw.h + padding * 2 };
}

export function minimapLayout(bounds, width = 142, height = 86) {
  const inset = { left: 6, top: 14, right: 6, bottom: 6 };
  const innerWidth = Math.max(1, width - inset.left - inset.right);
  const innerHeight = Math.max(1, height - inset.top - inset.bottom);
  const scale = Math.min(innerWidth / bounds.w, innerHeight / bounds.h);
  return {
    scale,
    x: inset.left + (innerWidth - bounds.w * scale) / 2,
    y: inset.top + (innerHeight - bounds.h * scale) / 2,
  };
}

export function drawMinimap(map, items, bounds, layout, width, height) {
  const surface = map.querySelector("canvas");
  const ratio = window.devicePixelRatio || 1;
  surface.width = Math.round(width * ratio);
  surface.height = Math.round(height * ratio);
  const ctx = surface.getContext("2d");
  ctx.scale(ratio, ratio);
  for (const item of items) {
    const x = layout.x + (item.x - bounds.x) * layout.scale;
    const y = layout.y + (item.y - bounds.y) * layout.scale;
    const w = Math.max(2, item.w * layout.scale), h = Math.max(2, item.h * layout.scale);
    if (item.minimapType === "group") { ctx.strokeStyle = "#7b8782"; ctx.strokeRect(x, y, w, h); }
    else { ctx.fillStyle = item.minimapType === "axis" ? "#8b2635" : "#cbd2d0"; ctx.fillRect(x, y, w, h); }
  }
}
