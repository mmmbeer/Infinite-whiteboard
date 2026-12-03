import { selectedPayload, placePayload } from "./clipboard.js";
import { assetDb, templateDb } from "./database.js";
import { effectiveNodeStyle, effectivePathType } from "./appearance.js";
import { state } from "./state.js";
import { confirmDialog, openModal, promptDialog, toast } from "./ui.js";
import { escapeHtml, uid } from "./utils.js";
import { icon } from "./icons.js";

export async function saveTemplate(name, payload = selectedPayload(), settings = state.board.settings) {
  if (!name.trim() || !payload || !(payload.nodes.length || payload.groups.length)) throw new Error("Select a card or frame and enter a name.");
  for (const node of payload.nodes) node.nodeStyle = effectiveNodeStyle(node, settings);
  for (const edge of payload.edges) edge.connectionType = effectivePathType(edge, settings);
  const ids = [...new Set(payload.nodes.map(node => node.assetId).filter(Boolean))];
  const assets = await Promise.all(ids.map(id => assetDb.get(id)));
  if (assets.some(asset => !asset?.blob)) throw new Error("An original image is missing from this selection.");
  const record = { id: uid("template"), name: name.trim(), payload, assets };
  await templateDb.put(record);
  return record;
}

export async function restoreTemplateAssets(record) {
  // The template owns its originals even after its source board is deleted.
  for (const asset of record.assets) {
    if (!(await assetDb.get(asset.id))?.blob) await assetDb.put(asset);
  }
}

export async function insertTemplate(record, point) {
  const board = state.board;
  await restoreTemplateAssets(record);
  if (board !== state.board) throw new Error("The board changed. Open Templates on the intended board.");
  return placePayload(record.payload, point, { template: true });
}

export async function nameTemplate() {
  const payload = selectedPayload();
  if (!payload) return;
  const settings = { ...state.board.settings };
  const initial = payload.groups.find(group => state.selected.has(group.id)) || payload.nodes[0];
  const name = await promptDialog({ title: "Save as template", label: "Template name", value: initial?.title || "New template" });
  if (!name) return;
  try { await saveTemplate(name, payload, settings); toast("Template saved", name); }
  catch (error) { toast("Template save failed", error.message, "error"); }
}

export async function showTemplates(point, refresh) {
  const board = state.board;
  const content = document.createElement("div");
  const modal = openModal({ title: "Templates", content });
  let busy = false;
  const render = async () => {
    const records = await templateDb.all();
    records.sort((a, b) => a.name.localeCompare(b.name));
    content.innerHTML = records.length ? "" : "<p>Select a card or frame and choose <strong>Save as template</strong> to reuse it across your boards.</p>";
    for (const record of records) {
      const row = document.createElement("div");
      row.className = "template-row";
      const cards = record.payload.nodes.length, frames = record.payload.groups.length;
      row.innerHTML = `<button class="button template-insert"><strong>${escapeHtml(record.name)}</strong><small>${cards} card${cards === 1 ? "" : "s"} · ${frames} frame${frames === 1 ? "" : "s"}</small></button><button class="button" data-delete-template title="Delete template" aria-label="Delete ${escapeHtml(record.name)}">${icon("Trash2")}</button>`;
      row.firstElementChild.onclick = async () => {
        if (busy || board !== state.board) return;
        busy = true;
        try { await insertTemplate(record, point); modal.close(); refresh(); }
        catch (error) { toast("Template insertion failed", error.message, "error"); }
        finally { busy = false; }
      };
      row.lastElementChild.onclick = async () => {
        if (!await confirmDialog({ title: "Delete template?", message: record.name, confirmLabel: "Delete", destructive: true })) return;
        try { await templateDb.delete(record.id); await render(); }
        catch (error) { toast("Template deletion failed", error.message, "error"); }
      };
      content.append(row);
    }
  };
  try { await render(); }
  catch (error) { modal.close(); toast("Could not load templates", error.message, "error"); }
}
