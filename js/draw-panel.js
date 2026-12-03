import { drawingPath, drawingTools } from "./drawing.js";
import { $ } from "./utils.js";

export function setupDrawPanel() {
  const panel = $("#drawing-options"), toggle = $('[data-tool="draw"]');
  const sample = { freehand:[[0,.8],[.2,.3],[.3,.15],[.45,.4],[.55,.8],[.7,.75],[1,.2]],
    path:[[0,.75],[.3,.25],[.6,.65],[1,.1]], line:[[0,.8],[1,.2]], arrow:[[0,.8],[1,.2],[.75,.18],[1,.2],[.88,.55]] };
  function buttons(shapes) {
    return shapes.map(shape => {
      const d = drawingPath({ shape, points:sample[shape], w:26, h:20, smoothing:0 });
      return `<button type="button" data-shape="${shape}" aria-pressed="${shape === "freehand"}"><svg viewBox="-3 -3 32 26" aria-hidden="true"><path d="${d}"/></svg>${drawingTools[shape]}</button>`;
    }).join("");
  }
  panel.innerHTML = `<div class="draw-choices">${buttons(["freehand","path","line","arrow"])}</div>
    <label class="pen-smoothing">Smoothing <output>0%</output><input type="range" min="0" max="100" step="1" value="0"></label>
    <div class="draw-choices shapes">${buttons(["rectangle","ellipse","diamond","triangle","hexagon","star"])}</div>
    <p class="path-tip" hidden>Click or tap each corner, then choose Finish path.</p>`;
  const pen = $(".pen-smoothing input",panel);
  let shape = "freehand";
  function show(open) {
    panel.hidden = !open; toggle.setAttribute("aria-expanded", String(open));
    if (open) panel.style.setProperty("--draw-offset", Math.min(0, innerHeight - 8 - panel.getBoundingClientRect().height - toggle.getBoundingClientRect().top) + "px");
  }
  panel.addEventListener("click", e => {
    const button = e.target.closest("[data-shape]");
    if (!button) return;
    const switchingToPen = shape !== "freehand" && button.dataset.shape === "freehand";
    shape = button.dataset.shape;
    for (const option of panel.querySelectorAll("[data-shape]")) option.setAttribute("aria-pressed", String(option === button));
    $(".pen-smoothing",panel).hidden = shape !== "freehand";
    $(".path-tip",panel).hidden = shape !== "path";
    // Keep the pen settings in reach when switching back from a shape.
    show(switchingToPen);
    if (panel.hidden) toggle.focus({ preventScroll:true });
  });
  pen.oninput = () => { $("output",panel).value = pen.value + "%"; };
  document.addEventListener("pointerdown", e => { if (!panel.hidden && !e.target.closest(".drawing-picker")) show(false); },true);
  return { show, get shape() { return shape; }, get smoothing() { return Number(pen.value); } };
}
