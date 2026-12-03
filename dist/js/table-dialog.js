import { columnNames, guessColumns, insertTable, mapTable, parseTable } from "./table-import.js";
import { state } from "./state.js";
import { openModal } from "./ui.js";
import { escapeHtml } from "./utils.js";

export function showTableImport(text, delimiter, point, title = "Imported timeline", board = state.board) {
  if (board !== state.board) throw Error("The board changed during import.");
  const rows = parseTable(text, delimiter);
  const guessed = guessColumns(rows[0]);
  const hasHeader = Object.values(guessed).some(i => i >= 0);
  const width = rows.reduce((max, row) => Math.max(max, row.length), 0);
  const form = document.createElement("div");
  form.className = "table-import";
  form.innerHTML = `<label class="check-field"><input type="checkbox" data-header> First row contains column names</label>
    <div class="table-mapping"></div>
    <label class="field" data-timeline hidden><span>Date timeline</span><select aria-label="Date timeline">
      <option value="">Create a timeline</option>${board.axes.filter(a => a.mode === "date" && !a.hidden && !a.locked)
        .map(a => `<option value="${escapeHtml(a.id)}">${escapeHtml(a.label)}</option>`).join("")}</select></label>
    <div class="table-preview"></div><p class="table-status" aria-live="polite"></p>`;
  const header = form.querySelector("[data-header]");
  header.checked = hasHeader;
  const columns = { ...guessed };
  if (columns.title < 0 && !Object.values(columns).includes(0)) columns.title = 0;
  function renderMapping() {
    const options = Array.from({length: width}, (_,i) => `<option value="${i}">${i+1}. ${escapeHtml((rows[0][i] || "").slice(0, header.checked ? 100 : 40))}</option>`).join("");
    form.querySelector(".table-mapping").innerHTML = Object.entries(columnNames).map(([key,aliases]) =>
      `<label class="field"><span>${aliases[0]}</span><select data-column="${key}"><option value="-1">${key === "title" ? "Choose column" : "Skip"}</option>${options}</select></label>`).join("");
    for (const select of form.querySelectorAll("[data-column]")) select.value = columns[select.dataset.column];
  }
  return new Promise(resolve => {
    const modal = openModal({ title: "Import spreadsheet", content: form, onClose: count => resolve(count ?? null),
      actions: [{ label: "Cancel" }, { label: "Import cards", className: "primary", close: false, onClick: () => {
        try {
          if (board !== state.board) throw Error("The board changed. Reopen the import on the intended board.");
          const records = mapTable(rows, columns, header.checked);
          modal.close(insertTable(records, point, columns.date >= 0 ? form.querySelector("[data-timeline] select").value : "", title));
        } catch (error) { status.textContent = error.message; }
      } }] });
    const status = form.querySelector(".table-status");
    const submit = modal.element.querySelector("button.primary");
    const preview = form.querySelector(".table-preview");
    function update() {
      const fields = Object.keys(columnNames).filter(key => columns[key] >= 0);
      const data = rows.slice(header.checked ? 1 : 0).filter(row => row.some(s => s.trim()));
      preview.innerHTML = fields.length ? `<table><caption>Preview · ${data.length} rows</caption><thead><tr>${fields.map(key => `<th>${columnNames[key][0]}</th>`).join("")}</tr></thead><tbody>${data.slice(0,3).map(row =>
        `<tr>${fields.map(key => `<td>${escapeHtml((row[columns[key]] || "").slice(0,120))}</td>`).join("")}</tr>`).join("")}</tbody></table>` : "";
      form.querySelector("[data-timeline]").hidden = columns.date < 0;
      try {
        mapTable(rows, columns, header.checked);
        status.textContent = columns.date >= 0 ? "Dates accept YYYY-MM-DD, M/D/YYYY, or a year. Existing timelines expand to fit." : "";
        submit.disabled = false;
      } catch (error) { status.textContent = error.message; submit.disabled = true; }
    }
    form.addEventListener("change", event => {
      if (event.target === header) renderMapping();
      if (event.target.dataset.column) columns[event.target.dataset.column] = Number(event.target.value);
      update();
    });
    renderMapping(); update();
  });
}
