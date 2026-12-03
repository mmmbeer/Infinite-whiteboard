import { dayNumber } from "./timeline.js";
import { normalizeRuler, presets } from "./ruler-scale.js";
import { tool } from "./icons.js";
import { openModal } from "./ui.js";
import { csvList } from "./utils.js";
import { commit, snapshot, state } from "./state.js";

export function editBoardRuler(viewCenter, onSave) {
  const scale = state.board.settings.ruler;
  const form = document.createElement("form");
  form.className = "ruler-settings";
  form.innerHTML = `<label class="check-field"><input name="visible" type="checkbox"> Show canvas ruler</label>
    <div class="field-row"><label class="field">Orientation<select name="orientation">
    <option value="x">Horizontal (top)</option><option value="y">Vertical (left)</option></select></label>
    <label class="field">Scale preset<select name="preset">${Object.entries(presets).map(([id, p]) =>
      `<option value="${id}">${p.label}</option>`).join("")}</select></label></div>
    <div class="field-row"><label class="field"><span data-spacing-label></span>
    <input name="spacing" type="number" step="any" min="0" required></label>
    <div class="field"><label for="ruler-anchor">Anchor position (board px)</label><div class="ruler-anchor">
    <input id="ruler-anchor" name="anchor" type="number" step="any" required>
    ${tool("Focus", "Set anchor at view center", "data-anchor-center")}</div></div></div>
    <label class="field">Date at anchor<input name="date" type="date" min="0001-01-01" max="9999-12-31" required></label>
    <label class="field">Value at anchor<input name="value" type="number" step="any" required></label>
    <label class="field">Stages in order (comma separated)<textarea name="stages" required></textarea></label>
    <p class="modal-copy">The anchor is measured from the board origin. Use Create (+) to place a timeline ruler with this scale.</p>`;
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
  form.querySelector("[data-anchor-center]").onclick = () => {
    fields.anchor.value = Number(viewCenter[fields.orientation.value].toFixed(2));
  };
  fields.preset.onchange = () => {
    fields.spacing.value = presets[fields.preset.value].spacing;
    updateFields();
  };
  updateFields();
  const save = () => {
    fields.spacing.setCustomValidity(fields.spacing.valueAsNumber > 0 ? "" : "Enter a positive distance.");
    fields.stages.setCustomValidity(csvList(fields.stages.value).length ? "" : "Enter at least one stage.");
    fields.date.setCustomValidity(Number.isFinite(dayNumber(fields.date.value)) ? "" : "Enter a valid date.");
    if (!form.reportValidity()) return;
    const next = normalizeRuler({ visible: fields.visible.checked, preset: fields.preset.value,
      orientation: fields.orientation.value, anchor: fields.anchor.valueAsNumber, spacing: fields.spacing.valueAsNumber,
      value: fields.value.valueAsNumber, date: fields.date.value, stages: csvList(fields.stages.value) });
    snapshot("Edit canvas ruler");
    state.board.settings.ruler = next;
    commit("ruler", false);
    modal.close();
    onSave();
  };
  const modal = openModal({ title: "Canvas ruler", content: form, actions: [
    { label: "Cancel" }, { label: "Apply scale", className: "primary", close: false, onClick: save },
  ] });
  form.onsubmit = event => { event.preventDefault(); save(); };
}
