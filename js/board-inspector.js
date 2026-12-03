import { nodeStyles, palettes, pathTypes } from "./appearance.js";
import { paletteStrip } from "./color-picker.js";
import { tool } from "./icons.js";
import { renderRulerControls } from "./ruler-controls.js";
import { state, snapshot, commit } from "./state.js";

export function renderBoardInspector(root, { close, tour, refresh, viewCenter, agentEditor }, rulerOpen) {
  const settings = state.board.settings;
  const sheet = document.createElement("div");
  sheet.className = "property-sheet compact-inspector board-inspector";
  function select(label, key, choices) {
    return `<label class="field"><span>${label}</span><select data-setting="${key}">${choices.map(([id, name]) =>
      `<option value="${id}" ${settings[key] === id ? "selected" : ""}>${name}</option>`).join("")}</select></label>`;
  }
  function toggle(label, key, tip = "") {
    return `<label class="setting-toggle" title="${tip}"><span>${label}</span><input type="checkbox" data-setting="${key}" ${settings[key] ? "checked" : ""}></label>`;
  }
  sheet.innerHTML = `<header class="inspector-head"><h2 tabindex="-1">Board settings</h2>${tool("X", "Close board settings", "data-close")}</header>
    <section class="property-section"><h3>Appearance</h3>
      ${select("Board palette", "palette", palettes.map(p => [p.id, p.name]))}
      <div class="palette-strip" aria-hidden="true">${paletteStrip(settings)}</div>
      ${select("Default node style", "nodeStyle", nodeStyles)}
      ${select("Default connection type", "connectionType", pathTypes)}
    </section>
    <section class="property-section"><h3>Snapping</h3>
      ${toggle("Snap to alignment guides", "snapEnabled", "Hold Alt while moving a card to bypass alignment snapping.")}
      ${toggle("Snap to dot grid", "gridSnap")}
      ${toggle("Attach cards to axis ticks", "axisSnap")}
      <label class="field snap-distance"><span>Snap distance (px)</span>
        <input type="number" min="2" max="30" step="1" required data-setting="snapDistance" value="${Number(settings.snapDistance) || 8}"></label>
    </section>
    <details class="board-ruler"${rulerOpen ? " open" : ""}><summary>Canvas ruler</summary></details>
    <footer class="property-section">${tool("SquareCode", "Agent editing", "data-agent-editor", true)}${tool("CircleHelp", "Replay tutorial", "data-open-tutorial", true)}</footer>`;
  root.replaceChildren(sheet);
  sheet.querySelector("[data-close]").onclick = close;
  sheet.querySelector("[data-open-tutorial]").onclick = tour;
  sheet.querySelector("[data-agent-editor]").onclick = agentEditor;
  sheet.addEventListener("keydown", event => {
    if (event.key === "Enter" && event.target.matches('input[type="number"], input[type="date"]')) {
      event.preventDefault();
      event.target.blur();
    }
  });
  sheet.addEventListener("change", event => {
    const field = event.target;
    const key = field.dataset.setting;
    if (!key || !field.reportValidity()) return;
    const value = field.type === "checkbox" ? field.checked : field.type === "number" ? field.valueAsNumber : field.value;
    if (value === settings[key]) return;
    snapshot("Edit board settings");
    settings[key] = value;
    if (key === "palette") sheet.querySelector(".palette-strip").innerHTML = paletteStrip(settings);
    commit("settings", false);
    refresh();
  });
  renderRulerControls(sheet.querySelector(".board-ruler"), viewCenter, refresh);
}
