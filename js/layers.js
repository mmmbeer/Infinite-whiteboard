import { icon, tool } from "./icons.js";
import { commit, snapshot, state } from "./state.js";
import { ancestorGroups, getItem, isEffectivelyHidden, isEffectivelyLocked, itemKind } from "./item-tree.js";
import { addLayer, renameLayer, removeLayer } from "./layer-actions.js";
import { bindLayerDrag } from "./layer-drag.js";
import { escapeHtml } from "./utils.js";

function itemRow(item, kind, byId) {
  const name = kind === "edge" ? item.label || `${byId.get(item.from)?.title || "Source"} → ${byId.get(item.to)?.title || "Destination"}`
    : item.title || item.label || "Untitled";
  const locked = isEffectivelyLocked(item), hidden = isEffectivelyHidden(item);
  const selected = state.selected.has(item.id) || state.selectedEdge === item.id;
  const id = escapeHtml(item.id);
  const symbols = { group: "Group", axis: "Ruler", edge: "Spline" };
  const type = symbols[kind] || ({ drawing:"Pencil", shape:"Pencil", "free-text":"Pilcrow" }[item.type] || "SquareCode");
  return `<div class="layer-row ${hidden ? "hidden-item" : ""} ${selected ? "selected" : ""}" data-item-id="${id}">
    ${grip(id, name, true, locked)}
    <button class="layer-focus" data-layer-focus="${id}" title="${escapeHtml(name)}">${icon(type)}<strong>${escapeHtml(name)}</strong></button>
    ${tool(locked ? "LockKeyhole" : "LockOpen", locked ? "Unlock item" : "Lock item", `data-layer-lock="${id}" aria-pressed="${locked}"`)}
    ${tool(hidden ? "EyeOff" : "Eye", hidden ? "Show item and parent frames" : "Hide item", `data-layer-hide="${id}" aria-pressed="${hidden}"`)}
  </div>`;
}

function grip(id, name, item, disabled = false) {
  const title = item ? "Drag to reorder or move to another layer. Use Up/Down to reorder or Left/Right for adjacent layers."
    : "Drag to reorder layers or use Up/Down.";
  return `<button class="layer-grip" data-grip="${id}" aria-label="Move ${escapeHtml(name)}" title="${title}" ${disabled ? "disabled" : ""}><i aria-hidden="true"></i></button>`;
}

export function mountLayers(root, canvas, close) {
  const sheet = document.createElement("section");
  sheet.className = "property-sheet layers-inspector";
  sheet.innerHTML = `<header class="inspector-head"><h2 tabindex="-1">Layers</h2><div>
    ${tool("Plus", "Add layer", "data-add-layer")}${tool("X", "Close layers", "data-close-layers")}
    </div></header><div class="layer-sections"></div>`;
  root.replaceChildren(sheet);
  const list = sheet.querySelector(".layer-sections");
  const folded = new Set();
  let boardId;

  function render() {
    if (boardId !== state.board.id) { folded.clear(); boardId = state.board.id; list.scrollTop = 0; }
    const focused = document.activeElement;
    const focusKey = list.contains(focused) && Object.entries(focused.dataset)[0];
    const top = list.scrollTop;
    const board = state.board;
    const entries = new Map();
    for (const [kind, items] of [["node", board.nodes], ["group", board.groups], ["axis", board.axes], ["edge", board.edges]]) {
      for (const item of items) entries.set(item.id, { item, kind });
    }
    const nodes = new Map(board.nodes.map(node => [node.id, node]));
    list.innerHTML = board.layers.toReversed().map(layer => {
      const id = escapeHtml(layer.id), name = escapeHtml(layer.name);
      const active = board.activeLayerId === layer.id, open = !folded.has(layer.id);
      const rows = open && layer.items.toReversed().map(key => {
        const entry = entries.get(key);
        return entry ? itemRow(entry.item, entry.kind, nodes) : "";
      }).join("");
      return `<section class="stack-layer" data-layer-id="${id}"><header class="layer-heading ${active ? "active" : ""}">
        ${grip(id, layer.name, false)}
        ${tool(open ? "ChevronDown" : "ChevronRight", open ? "Collapse layer" : "Expand layer", `data-fold="${id}" aria-expanded="${open}"`)}
        <button class="layer-name" data-activate="${id}" aria-pressed="${active}" title="Make active for new items">${name}</button>
        ${tool("Pencil", "Rename layer", `data-rename="${id}"`)}
        ${tool("Trash2", "Remove layer and keep its items", `data-remove="${id}" ${board.layers.length < 2 ? "disabled" : ""}`)}
        </header>${open ? rows || '<div class="layer-empty">Drop items here</div>' : ""}</section>`;
    }).join("");
    list.scrollTop = top;
    if (focusKey) {
      const button = [...list.querySelectorAll("button")].find(el => el.dataset[focusKey[0]] === focusKey[1]);
      button?.focus({ preventScroll: true });
    }
  }

  const refresh = () => canvas.refresh("layers");
  function editName(id) {
    const button = [...list.querySelectorAll("[data-activate]")].find(el => el.dataset.activate === id);
    const input = document.createElement("input");
    input.className = "layer-name-input"; input.value = button.textContent;
    input.setAttribute("aria-label", "Layer name");
    button.replaceWith(input);
    let done = false;
    function finish(save) {
      if (done) return;
      done = true;
      input.replaceWith(button);
      button.focus({ preventScroll: true });
      if (save && renameLayer(id, input.value)) refresh();
    }
    input.onblur = () => finish(true);
    input.onkeydown = event => {
      if (["Enter", "Escape"].includes(event.key)) {
        event.preventDefault(); event.stopPropagation(); finish(event.key === "Enter");
      }
    };
    input.focus(); input.select();
  }
  sheet.addEventListener("click", event => {
    const button = event.target.closest("button");
    if (!button) return;
    const data = button.dataset;
    if ("closeLayers" in data) return close();
    if ("addLayer" in data) {
      let n = state.board.layers.length + 1;
      const names = new Set(state.board.layers.map(layer => layer.name));
      while (names.has("Layer " + n)) n++;
      addLayer("Layer " + n); refresh(); editName(state.board.activeLayerId); return;
    }
    if (data.rename) return editName(data.rename);
    if (data.remove) { if (removeLayer(data.remove)) refresh(); return; }
    if (data.fold) { if (!folded.delete(data.fold)) folded.add(data.fold); render(); return; }
    if (data.activate && state.board.activeLayerId !== data.activate) {
      state.board.activeLayerId = data.activate; commit("active-layer", false); render(); return;
    }
    const id = data.layerLock || data.layerHide || data.layerFocus;
    if (!id) return;
    const item = getItem(id);
    if (!item) return;
    const ancestors = ancestorGroups(item.groupId || item.parentId);
    if (data.layerLock) {
      snapshot("Layer item lock");
      const unlock = isEffectivelyLocked(item);
      item.locked = !unlock;
      if (unlock) ancestors.forEach(group => { group.locked = false; });
      commit("locked", false); refresh(); return;
    }
    if (data.layerHide || isEffectivelyHidden(item)) {
      snapshot("Layer item visibility");
      const show = isEffectivelyHidden(item);
      item.hidden = !show;
      if (show) ancestors.forEach(group => { group.hidden = false; group.collapsed = false; });
      commit("visibility", false); refresh();
    }
    if (data.layerFocus) {
      const kind = itemKind(item);
      if ((event.ctrlKey || event.metaKey || event.shiftKey) && kind !== "edge") {
        state.selectedEdge = null;
        if (!state.selected.delete(id)) state.selected.add(id);
        canvas.refreshSelection();
      } else canvas.focusItem(kind, id);
    }
  });
  bindLayerDrag(sheet, refresh);
  render();
  sheet.querySelector("h2").focus({ preventScroll: true });
  return render;
}
