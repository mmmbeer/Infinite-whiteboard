import { glyphPaths } from "./glyph-data.js";
import { openModal } from "./ui.js";

export function validIcon(id) {
  return typeof id === "string" && Object.hasOwn(glyphPaths, id) ? id : "";
}

const names = new Map(Object.keys(glyphPaths).map(id => {
  const label = id.slice(id.indexOf("-") + 1).replaceAll("-", " ");
  return [id, label[0].toUpperCase() + label.slice(1)];
}));

export function glyph(id) {
  return validIcon(id) ? `<svg class="board-glyph" viewBox="0 0 15 15" aria-hidden="true"><path d="${glyphPaths[id]}"/></svg>` : "";
}

export function drawGlyph(ctx, id, x, y, size) {
  if (!validIcon(id)) return;
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(size / 15, size / 15);
  ctx.fill(new Path2D(glyphPaths[id]));
  ctx.restore();
}

export function iconControl(item) {
  return `<div class="field"><span>Icon</span><button type="button" class="button item-icon-choice" data-choose-icon aria-label="Choose icon">${glyph(item.icon)}${names.get(item.icon) || "No icon"}</button></div>`;
}

export function chooseIcon(current, apply) {
  const content = document.createElement("div");
  content.className = "icon-browser";
  content.innerHTML = '<div class="icon-search"><input type="search" aria-label="Search icons" placeholder="Search icons"><button class="button" data-none>No icon</button></div><div class="glyph-results"></div>';
  const modal = openModal({ title: "Choose icon", content });
  const search = content.querySelector("input");
  const results = content.querySelector(".glyph-results");
  const render = () => {
    const query = search.value.trim().toLowerCase();
    const sections = [];
    for (const [prefix, title] of [["general-", "General"], ["maki-", "Places and activities"]]) {
      const buttons = [];
      for (const [id, name] of names) {
        if (!id.startsWith(prefix) || !name.toLowerCase().includes(query)) continue;
        buttons.push(`<button class="glyph-option" data-glyph="${id}" aria-label="${name}" title="${name}" aria-pressed="${id === current}">${glyph(id)}<span>${name}</span></button>`);
      }
      if (buttons.length) sections.push(`<h3>${title}</h3><div class="glyph-grid" role="group" aria-label="${title}">${buttons.join("")}</div>`);
    }
    results.innerHTML = sections.join("") || "<p>No matching icons.</p>";
  };
  content.addEventListener("click", event => {
    const button = event.target.closest("[data-glyph],[data-none]");
    if (button) { modal.close(); apply(button.dataset.glyph || ""); }
  });
  search.addEventListener("input", render);
  render();
}
