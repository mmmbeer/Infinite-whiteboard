import { paletteFor } from "./appearance.js";

export function paletteStrip(settings) {
  return paletteFor(settings).colors.map(color => `<i style="background:${color}"></i>`).join("");
}

export function colorPicker(settings, value, key, label, path = false) {
  const palette = paletteFor(settings);
  const color = /^#[0-9a-f]{6}$/i.test(value) ? value.toLowerCase() : palette.colors[0];
  const swatches = palette.colors.map(hex => `<button type="button" data-swatch="${hex}" ${path ? `data-path-color="${hex}"` : ""}
    style="--swatch:${hex}" title="${hex}" aria-label="${label} ${hex}" aria-pressed="${color === hex}"></button>`).join("");
  return `<div class="color-picker" role="group" aria-label="${label}" data-palette="${palette.id}">${swatches}
    <label class="custom-color" title="Custom ${label.toLowerCase()}"><span aria-hidden="true">+</span>
      <input type="color" ${path ? "data-path-field" : "data-field"}="${key}" value="${color}" aria-label="Custom ${label.toLowerCase()}">
    </label></div>`;
}

export function syncSwatches(picker, color) {
  const custom = picker.querySelector("input");
  custom.value = color;
  let standard = false;
  for (const button of picker.querySelectorAll("[data-swatch]")) {
    const selected = button.dataset.swatch === custom.value;
    button.setAttribute("aria-pressed", String(selected));
    if (selected) standard = true;
  }
  picker.style.setProperty("--custom-color", custom.value);
  picker.classList.toggle("custom-selected", !standard);
}

// Send palette selections through the same change handler as a native custom color.
export function bindColorPicker(root) {
  root.addEventListener("click", event => {
    const swatch = event.target.closest("[data-swatch]");
    if (!swatch) return;
    const input = swatch.closest(".color-picker").querySelector("input");
    if (input.disabled) return;
    input.value = swatch.dataset.swatch;
    input.dispatchEvent(new Event("change", { bubbles: true }));
  });
  root.addEventListener("change", event => {
    if (event.target.matches('input[type="color"]')) syncSwatches(event.target.closest(".color-picker"), event.target.value);
  });
  for (const picker of root.querySelectorAll(".color-picker")) syncSwatches(picker, picker.querySelector("input").value);
}
