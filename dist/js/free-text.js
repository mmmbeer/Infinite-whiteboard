import { newNode, state, snapshot, commit } from "./state.js";
import { clamp } from "./utils.js";
import { isEffectivelyLocked } from "./item-tree.js";

export const fontFamilies = ["Archivo Black", "Barlow Condensed", "Bebas Neue", "Bricolage Grotesque", "Caveat", "Cinzel", "Cormorant Garamond", "Courier Prime", "Crimson Text", "DM Sans", "DM Serif Display", "Exo 2", "Figtree", "Fraunces", "IBM Plex Mono", "Instrument Serif", "Lobster", "Lora", "Merriweather", "Nunito", "Oswald", "Pacifico", "Permanent Marker", "Playfair Display", "Space Grotesk", "Work Sans"];
export const isFreeText = node => node?.type === "free-text";
export const fontFamily = node => fontFamilies.includes(node.fontFamily) ? node.fontFamily : "DM Sans";
export const fontSize = node => clamp(Number(node.fontSize) || 48, 8, 320);
const lineHeight = size => size * 1.2;
const inset = 4;
let measure;
function measureContext() { return measure ||= document.createElement("canvas").getContext("2d"); }
function font(node) { return `${node.italic ? "italic" : "normal"} ${node.bold ? 700 : 400} ${fontSize(node)}px "${fontFamily(node)}"`; }
const graphemes = typeof Intl.Segmenter === "function" ? new Intl.Segmenter(undefined, { granularity:"grapheme" }) : null;
const characters = text => graphemes ? Array.from(graphemes.segment(text), item => item.segment) : Array.from(text);

function wrappedLines(content, width, ctx) {
  const lines = [];
  for (const paragraph of content.split("\n")) {
    if (ctx.measureText(paragraph).width <= width) { lines.push(paragraph); continue; }
    let line = "";
    for (const word of paragraph.match(/\s+|\S+/gu) || []) {
      if (line && ctx.measureText(line + word).width > width) {
        lines.push(line.trimEnd()); line = "";
        if (!word.trim()) continue;
      }
      if (ctx.measureText(word).width <= width) { line += word; continue; }
      for (const ch of characters(word)) {
        if (line && ctx.measureText(line + ch).width > width) { lines.push(line); line = ""; }
        line += ch;
      }
    }
    lines.push(line);
  }
  return lines;
}

function layout(node, ctx) {
  const size = fontSize(node);
  ctx.font = font(node);
  const align = ["center","right"].includes(node.textAlign) ? node.textAlign : "left";
  const x = align === "center" ? node.w / 2 : align === "right" ? node.w-inset : inset;
  const metrics = ctx.measureText("Hg");
  const ascent = metrics.fontBoundingBoxAscent ?? size*.8;
  const descent = metrics.fontBoundingBoxDescent ?? size*.2;
  return { align, x, y:inset + (lineHeight(size)-ascent-descent)/2 + ascent, step:lineHeight(size),
    lines:wrappedLines(String(node.content || ""), Math.max(1,node.w-2*inset),ctx) };
}

function naturalWidth(node) {
  const ctx = measureContext();
  ctx.font = font(node);
  let widest = 0;
  for (const line of String(node.content || "").split("\n")) widest = Math.max(widest, ctx.measureText(line).width);
  return clamp(Math.ceil(widest) + 2*inset + 2, 40, 840);
}

export const usesNaturalWidth = node => Math.abs(node.w - naturalWidth(node)) < 1;

function fitDimensions(node, fitWidth) {
  const ctx = measureContext();
  if (fitWidth) node.w = naturalWidth(node);
  const { lines, step } = layout(node,ctx);
  node.h = Math.ceil(2*inset + lines.length*step);
}

// A newly chosen face may still be loading. Only correct the edit that requested it.
export function fitFreeText(node, fitWidth, onFontReady) {
  fitDimensions(node, fitWidth);
  const face = font(node);
  if (document.fonts.check(face)) return;
  const board = state.board;
  const { content, w, h } = node;
  document.fonts.load(face).then(() => {
    if (board !== state.board || !board.nodes.includes(node) || font(node) !== face ||
        node.content !== content || node.w !== w || node.h !== h || !document.fonts.check(face)) return;
    fitDimensions(node, fitWidth);
    if (node.w !== w || node.h !== h) {
      commit("font-metrics", false);
      onFontReady();
    }
  }).catch(() => {});
}

const drawings = new WeakMap();
export function renderFreeText(svg, node) {
  const face = font(node);
  const loaded = document.fonts.check(face);
  const key = JSON.stringify([face,loaded,node.content,node.w,node.textAlign]);
  if (drawings.get(svg) === key) return;
  drawings.set(svg,key);
  const { align, x, y, step, lines } = layout(node, measureContext());
  const ns = "http://www.w3.org/2000/svg";
  const text = document.createElementNS(ns,"text");
  text.style.font = face;
  text.style.whiteSpace = "pre";
  text.setAttribute("text-anchor", { left:"start", center:"middle", right:"end" }[align]);
  for (const [i,line] of lines.entries()) {
    const span = document.createElementNS(ns,"tspan");
    span.setAttribute("x",x); span.setAttribute("y",y+i*step);
    span.textContent = line; text.append(span);
  }
  svg.replaceChildren(text);
  if (!loaded) document.fonts.load(face).then(() => {
    if (svg.isConnected && drawings.get(svg) === key && document.fonts.check(face)) renderFreeText(svg,node);
  }).catch(() => {});
}

export async function drawFreeText(ctx,node) {
  await document.fonts.load(font(node)).catch(() => {});
  const { align,x,y,step,lines } = layout(node,ctx);
  ctx.beginPath(); ctx.rect(0,0,node.w,node.h); ctx.clip();
  ctx.fillStyle = node.color; ctx.textAlign = align; ctx.textBaseline = "alphabetic";
  lines.forEach((line,i) => ctx.fillText(line,x,y+i*step));
}

export function editFreeText(canvas, point, existing = null) {
  if (existing && isEffectivelyLocked(existing)) return;
  canvas.finishText?.();
  canvas.setTool("select");
  const board = state.board;
  const node = existing || newNode({ type:"free-text", title:"Free text", content:"", ...point,
    fontFamily:"DM Sans", fontSize:48, textAlign:"left", color:"#f4e9da", w:360, h:68 });
  const fitWidth = !existing || usesNaturalWidth(existing);
  const editor = document.createElement("textarea");
  editor.className = "free-text-editor";
  editor.setAttribute("aria-label","Edit free text");
  editor.placeholder = "Type a heading";
  editor.title = "Enter to finish. Shift+Enter for a new line. Escape to cancel.";
  editor.value = node.content; editor.style.font = font(node); editor.style.color = node.color;
  editor.style.lineHeight = lineHeight(fontSize(node)) + "px"; editor.style.textAlign = node.textAlign || "left";
  editor.style.width = node.w + "px"; editor.style.height = node.h + "px";
  editor.style.transform = `translate(${node.x}px,${node.y}px) rotate(${node.rotation || 0}deg)`;
  const original = existing && canvas.nodesLayer.querySelector(`[data-id="${CSS.escape(node.id)}"]`);
  original?.classList.add("editing-lettering");
  let done = false;
  function finish(save = true) {
    if (done) return;
    done = true; canvas.finishText = null; editor.remove(); original?.classList.remove("editing-lettering");
    if (!save || board !== state.board || (existing && (!board.nodes.includes(node) || isEffectivelyLocked(node)))) return;
    const content = editor.value;
    if (existing ? content === existing.content : !content.trim()) return;
    snapshot(existing ? "Edit free text" : "Add free text");
    node.content = content; node.title = content.trim().split("\n",1)[0].slice(0,80) || "Free text";
    fitFreeText(node, fitWidth, () => canvas.refresh("inspector-live"));
    if (!existing) board.nodes.push(node);
    state.selected = new Set([node.id]); state.selectedEdge = null;
    commit("free-text",false); canvas.refresh("free-text");
  }
  canvas.finishText = finish;
  editor.addEventListener("input", () => {
    const draft = { ...node, content: editor.value };
    fitDimensions(draft, fitWidth);
    if (fitWidth) editor.style.width = Math.max(existing ? 40 : 160, draft.w) + "px";
    editor.style.height = Math.max(lineHeight(fontSize(node)) + 2*inset, draft.h) + "px";
  });
  editor.addEventListener("blur", () => finish());
  editor.addEventListener("keydown", event => {
    if (event.isComposing) return;
    if (event.key === "Escape" || event.key === "Enter" && !event.shiftKey) {
      event.preventDefault(); event.stopPropagation(); finish(event.key !== "Escape");
      canvas.viewport.focus({ preventScroll:true });
    }
  });
  for (const event of ["pointerdown","dblclick","contextmenu"]) editor.addEventListener(event, e => e.stopPropagation());
  canvas.world.append(editor); editor.focus({ preventScroll:true });
  editor.setSelectionRange(editor.value.length,editor.value.length);
}
