import { dayNumber } from "./timeline.js";
import { presets } from "./ruler-scale.js";
import { tool } from "./icons.js";
import { csvList } from "./utils.js";
import { commit, snapshot, state } from "./state.js";

export function renderRulerControls(section, viewCenter, refresh) {
  const scale = state.board.settings.ruler;
  const form = document.createElement("form");
  form.className = "property-section ruler-settings";
  form.innerHTML = `<label class="setting-toggle"><span>Show canvas ruler</span><input name="visible" type="checkbox"></label>
    <label class="field"><span>Orientation</span><select name="orientation">
      <option value="x">Horizontal (top)</option><option value="y">Vertical (left)</option></select></label>
    <label class="field"><span>Scale preset</span><select name="preset">${Object.entries(presets).map(([id, p]) =>
      `<option value="${id}">${p.label}</option>`).join("")}</select></label>
    <label class="field"><span data-spacing-label></span><input name="spacing" type="number" step="any" min="0" required></label>
    <div class="field anchor-field"><label for="ruler-anchor">Anchor position (board px)</label>
      <div class="ruler-anchor"><input id="ruler-anchor" name="anchor" type="number" step="any" required>
      ${tool("Focus", "Set anchor at view center", "data-anchor-center")}</div></div>
    <label class="field"><span>Date at anchor</span><input name="date" type="date" min="0001-01-01" max="9999-12-31" required></label>
    <label class="field"><span>Value at anchor</span><input name="value" type="number" step="any" required></label>
    <label class="field"><span>Stages in order (comma separated)</span><textarea name="stages" rows="2" required></textarea></label>`;
  const fields = form.elements;
  fields.visible.checked = scale.visible;
  for (const key of ["orientation", "preset", "spacing", "anchor", "date", "value"]) fields[key].value = scale[key];
  fields.stages.value = scale.stages.join(", ");
  function updateFields() {
    const preset = fields.preset.value;
    const calendar = preset !== "number" && preset !== "eras";
    for (const [key, show] of [["date", calendar], ["value", preset === "number"], ["stages", preset === "eras"]]) {
      fields[key].disabled = !show;
      fields[key].closest("label").hidden = !show;
    }
    form.querySelector("[data-spacing-label]").textContent = "Board px per " + (calendar ? "day" : preset === "number" ? "unit" : "stage");
  }
  function apply(field) {
    const key = field.name;
    let value = field.value;
    if (field.type === "checkbox") value = field.checked;
    if (field.type === "number") value = field.valueAsNumber;
    if (key === "stages") value = csvList(value);
    field.setCustomValidity("");
    if (key === "spacing" && !(value > 0)) field.setCustomValidity("Enter a positive distance.");
    if (key === "stages" && !value.length) field.setCustomValidity("Enter at least one stage.");
    if (key === "date" && !Number.isFinite(dayNumber(value))) field.setCustomValidity("Enter a valid date.");
    if (!field.reportValidity() || (value === scale[key])) return;
    snapshot("Edit canvas ruler");
    scale[key] = value;
    if (key === "preset") {
      scale.spacing = presets[value].spacing;
      fields.spacing.value = scale.spacing;
      fields.spacing.setCustomValidity("");
      updateFields();
    }
    commit("ruler", false);
    refresh();
  }
  form.onchange = event => apply(event.target);
  form.onsubmit = event => { event.preventDefault(); document.activeElement?.blur(); };
  form.querySelector("[data-anchor-center]").onclick = () => {
    fields.anchor.value = Number(viewCenter()[scale.orientation].toFixed(2));
    apply(fields.anchor);
  };
  updateFields();
  section.append(form);
}
