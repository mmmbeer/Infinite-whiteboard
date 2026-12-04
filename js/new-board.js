import { boardStarters, buildStarter } from "./board-starters.js";
import { copyPayloadItems } from "./clipboard.js";
import { templateDb } from "./database.js";
import { createBoard, emptyBoard } from "./state.js";
import { drawStarterPreview } from "./starter-preview.js";
import { restoreTemplateAssets } from "./templates.js";
import { $, escapeHtml } from "./utils.js";

export function showNewBoard(initial = "blank") {
  const dialog = document.createElement("dialog");
  dialog.className = "new-board-dialog";
  dialog.setAttribute("closedby", "any");
  dialog.setAttribute("aria-labelledby", "new-board-heading");
  dialog.innerHTML = `<form>
    <header><h2 id="new-board-heading">New board</h2><button type="button" class="modal-close" aria-label="Close">×</button></header>
    <div class="starter-scroll"><div class="starter-grid" data-builtins></div>
      <section data-saved hidden><h3>Saved templates</h3><div class="starter-grid"></div></section>
      <p data-load-error role="status" hidden></p>
    </div>
    <footer><label class="starter-title">Board title<input name="title" autocomplete="off"></label>
      <label class="starter-ruler"><input type="checkbox" name="showRuler">Show timeline ruler</label>
      <div class="starter-actions"><button type="button" class="button" data-cancel>Cancel</button>
      <button type="submit" class="button primary">Create board</button></div>
      <p data-create-error role="alert" hidden></p>
    </footer></form>`;
  const choices = new Map();
  const title = $("input[name=title]", dialog);
  const form = $("form", dialog);
  let busy = false;
  let created = null;
  function addChoice(container, id, name, detail, items, record) {
    const tile = document.createElement("label");
    tile.className = "starter-tile";
    tile.innerHTML = `<input type="radio" name="starter" aria-label="${escapeHtml(name)}">
      <span class="starter-picture" aria-hidden="true"></span>
      <strong>${escapeHtml(name)}</strong><small>${escapeHtml(detail)}</small>`;
    const radio = $("input", tile);
    const description = $("small", tile);
    description.id = `starter-detail-${choices.size}`;
    radio.setAttribute("aria-describedby", description.id);
    radio.value = id;
    const blank = id === "blank";
    const defaultTitle = blank ? "Untitled board" : name;
    choices.set(id, { defaultTitle, items, record });
    const picture = $(".starter-picture", tile);
    if (blank) picture.classList.add("empty");
    else {
      const canvas = document.createElement("canvas");
      drawStarterPreview(canvas, items);
      picture.append(canvas);
    }
    container.append(tile);
    return radio;
  }
  const builtins = $("[data-builtins]", dialog);
  for (const starter of boardStarters) {
    addChoice(builtins, starter.id, starter.name, starter.detail, buildStarter(starter));
  }
  const firstChoice = choices.has(initial) ? initial : "blank";
  const selected = $(`input[value="${firstChoice}"]`, builtins);
  selected.checked = true;
  title.placeholder = choices.get(firstChoice).defaultTitle;
  form.addEventListener("change", event => {
    if (event.target.name === "starter") title.placeholder = choices.get(event.target.value).defaultTitle;
  });
  async function loadSaved() {
    try {
      const records = await templateDb.all();
      if (!dialog.open || !records.length) return;
      const section = $("[data-saved]", dialog);
      for (const record of records.sort((a, b) => a.name.localeCompare(b.name))) {
        const { nodes, groups } = record.payload;
        const detail = [`${nodes.length} card${nodes.length === 1 ? "" : "s"}`, `${groups.length} frame${groups.length === 1 ? "" : "s"}`].join(" · ");
        addChoice($(".starter-grid", section), record.id, record.name, detail, record.payload, record);
      }
      section.hidden = false;
    } catch {
      const error = $("[data-load-error]", dialog);
      error.textContent = "Saved templates could not be loaded.";
      error.hidden = false;
    }
  }
  const dismiss = () => { if (!busy) dialog.close(); };
  $(".modal-close", dialog).onclick = dismiss;
  $("[data-cancel]", dialog).onclick = dismiss;
  dialog.addEventListener("cancel", event => { if (busy) event.preventDefault(); });
  form.onsubmit = async event => {
    event.preventDefault();
    if (busy) return;
    busy = true;
    const choice = choices.get(form.elements.starter.value);
    const name = title.value.trim() || choice.defaultTitle;
    form.inert = true;
    try {
      let source = choice.items;
      if (choice.record) {
        await restoreTemplateAssets(choice.record);
        const { order, ...items } = copyPayloadItems(choice.items, { x: 0, y: 0 });
        source = Object.assign(emptyBoard(), items);
        source.layers[0].items = order;
      }
      source.settings.ruler.visible = form.elements.showRuler.checked;
      created = await createBoard(name, source);
      dialog.close();
    } catch (err) {
      const error = $("[data-create-error]", dialog);
      error.textContent = `Could not create the board. ${err.message}`;
      error.hidden = false;
      form.inert = false;
      busy = false;
      $("button[type=submit]", form).focus();
    }
  };
  $("#modal-root").append(dialog);
  const result = new Promise(resolve => dialog.addEventListener("close", () => {
    dialog.remove();
    resolve(created);
  }, { once: true }));
  dialog.showModal();
  selected.focus({ preventScroll: true });
  loadSaved();
  return result;
}
