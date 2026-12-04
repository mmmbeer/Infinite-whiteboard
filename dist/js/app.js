import { installAgentTools } from "./agent-tools.js";
import { showAgentEditor } from "./agent-dialog.js";
import { editFreeText, isFreeText } from "./free-text.js";
import { isDrawing } from "./drawing.js";
import { nameTemplate, showTemplates } from "./templates.js";
import { renderBoardInspector } from "./board-inspector.js";
import { tool } from "./icons.js";
import { canCleanChildren, cleanChildren } from "./clean-children.js";
import { activeSkill, arrangeTree, togglePrerequisites } from "./skill-tree.js";
import { InfiniteCanvas } from "./canvas.js";
import { newTimelineFields, readTimelineFields } from "./timeline-controls.js";
import { createAxis } from "./axes.js";
import { copySelection, cutSelection, duplicateSelection, pasteSelection, readPasteEvent } from "./clipboard.js";
import { showExportOptions } from "./exporter.js";
import { createGroup } from "./groups.js";
import { importFiles } from "./importer.js";
import { arrangeTools, editTextNode, renderInspector } from "./inspector.js";
import { openMarkdownEditor } from "./markdown-editor.js";
import { captureRegion } from "./screenshot.js";
import { addNode, canRedo, canUndo, commit, getNode, loadBoard, onSaveStatus, redo, removeSelected, snapshot, state, subscribe, undo } from "./state.js";
import { closeContextMenu, openContextMenu, openModal, promptDialog, toast } from "./ui.js";
import { $, $$, csvList, escapeHtml, isTypingTarget } from "./utils.js";
import { showNewBoard } from "./new-board.js";
import { bindBoardMenu } from "./board-menu.js";
import { restoreBoardFile, showBoardManager, showSearch, startNewBoard, switchBoard } from "./workspace.js";
import { alignSelection, autoLayoutSelection, distributeSelection, selectionBounds } from "./arrange.js";
import { reorderSelected, setSelectedState, toggleGroupCollapse, translateSelection } from "./item-actions.js";
import { bookmarkRulerHere, showBookmarks } from "./navigation.js";
import { mountLayers } from "./layers.js";
import { getGroup, getItem, isEffectivelyHidden, isEffectivelyLocked, topLevelSelection } from "./item-tree.js";
import { showTutorial, showTutorialOnce } from "./tutorial.js";

let canvas, agentTools;
let pendingImportPoint = null;

let inspectedBoard = null;
let renderLayers = null;
let settingsSelection = "";
const showRuler = () => openBoardSettings(true);
const selectionKey = () => JSON.stringify([state.selectedEdge, ...state.selected]);
const inspectorActions = { editRuler: showRuler, remove: deleteSelection, duplicate: duplicateItems, group: createSelectedGroup, ungroup: ungroupSelection };

function selectionChanged(reason) {
  const root = $("#inspector");
  const selected = state.selected.size || state.selectedEdge;
  if (inspectedBoard && selected && (reason === "selection" || selectionKey() !== settingsSelection)) inspectedBoard = null;
  if (renderLayers) {
    renderLayers();
  } else if (inspectedBoard) {
    if (inspectedBoard !== state.board || reason === "ruler-visibility") openBoardSettings(root.querySelector(".board-ruler")?.open, false);
    settingsSelection = selectionKey();
  } else {
    root.removeAttribute("data-board-settings");
    renderInspector(root, () => canvas.refresh("inspector-live"), inspectorActions);
  }
  $("#settings-btn").setAttribute("aria-expanded", String(Boolean(inspectedBoard)));
  updateActionStates();
}

function deleteSelection() {
  if (removeSelected()) { canvas.refresh("delete"); toast("Removed from board"); }
}

function selectNode(node) {
  state.selected.clear(); state.selected.add(node.id); state.selectedEdge = null; canvas.refresh("create");
}

async function createText(point, type = "text") {
  const content = type === "markdown"
    ? await openMarkdownEditor({ title: "Create Markdown card", confirmLabel: "Create" })
    : await promptDialog({ title: "Create text card", label: "Text", multiline: true, placeholder: "Write a note…", confirmLabel: "Create" });
  if (content === null) return;
  const firstLine = content.split("\n").find((line) => line.trim())?.replace(/^#+\s*/, "").slice(0, 42) || "Untitled";
  const node = addNode({ type, title: firstLine, content, x: point.x, y: point.y, w: 300, h: 180 }); selectNode(node);
}

function chooseUpload(point) { pendingImportPoint = point; $("#file-input").click(); }

function creationActions(point) {
  return [
    { id: "text", label: "Text card", detail: "A quick editable note.", action: () => createText(point) },
    { id: "markdown", label: "Markdown card", detail: "Headings, emphasis, lists, and links.", action: () => createText(point, "markdown") },
    { id: "free-text", label: "Free text", detail: "Type a heading directly on the canvas.", action: () => editFreeText(canvas, point) },
    { id: "template", label: "Templates", detail: "Insert a saved card or frame.", action: () => showTemplates(point, () => canvas.refresh("template")) },
    { id: "upload", label: "Upload assets", detail: "Images, text, Markdown, CSV, or TSV files.", action: () => chooseUpload(point) },
    { id: "paste", label: "Paste here", detail: "Spreadsheet rows, screenshots, text, URLs, or board items.", action: () => pasteItems(point) },
    { id: "ruler", label: "Timeline ruler", detail: "Measure this part of the board using the canvas scale.", action: () => {
      createAxis({ ...point, mode: "ruler", label: "Timeline ruler", orientation: state.board.settings.ruler.orientation, length: 720 });
      canvas.refresh("ruler");
    } },
    { id: "axis", label: "Event timeline or custom axis", detail: "Set a separate range for dated events, eras, or values.", action: () => showAxisDialog(point) },
    { id: "frame", label: "Empty frame", detail: "A resizable section for nested content.", action: () => {
      createGroup([], "New frame", point);
      canvas.refresh("group");
    } },
  ];
}

function showCreateMenu(point = canvas.viewportCenter()) {
  const content = document.createElement("div");
  content.className = "create-menu";
  const modal = openModal({ title: "Create on board", content });
  for (const { id, label, detail, action } of creationActions(point)) {
    const button = document.createElement("button");
    button.className = "create-choice";
    button.dataset.create = id;
    button.innerHTML = `<strong>${escapeHtml(label)}</strong><span>${escapeHtml(detail)}</span>`;
    button.onclick = () => { modal.close(); action(); };
    content.append(button);
  }
}

function showAxisDialog(point = canvas.viewportCenter()) {
  const form = document.createElement("div");
  form.innerHTML = `<div class="field"><label>Axis label</label><input data-axis-label value="Timeline" /></div><div class="field-row"><div class="field"><label>Orientation</label><select data-axis-orientation><option value="x">Horizontal</option><option value="y">Vertical</option></select></div><div class="field"><label>Scale</label><select data-axis-mode><option value="eras">Eras / stages</option><option value="number">Numeric values</option><option value="date">Calendar dates</option></select></div></div><div class="hidden" data-date-fields>${newTimelineFields()}</div><div class="field" data-era-fields><label>Eras or stages — comma separated</label><textarea data-axis-eras placeholder="Ancient, Medieval, Modern">Ancient, Medieval, Modern</textarea></div><div class="field-row hidden" data-number-fields><div class="field"><label>Minimum</label><input type="number" data-axis-min value="0" /></div><div class="field"><label>Maximum</label><input type="number" data-axis-max value="100" /></div><div class="field"><label>Step</label><input type="number" data-axis-step value="25" /></div></div>`;
  form.querySelector("[data-axis-mode]").addEventListener("change", (event) => { form.querySelector("[data-era-fields]").classList.toggle("hidden", event.target.value !== "eras"); form.querySelector("[data-date-fields]").classList.toggle("hidden", event.target.value !== "date"); form.querySelector("[data-number-fields]").classList.toggle("hidden", event.target.value !== "number"); });
  openModal({ title: "Add an axis", content: form, actions: [{ label: "Cancel", onClick: () => null }, { label: "Add axis", className: "primary", close: false, onClick: (body, close) => {
    const dates = $("[data-axis-mode]", body).value === "date" ? readTimelineFields(body) : {};
    if (!dates) return;
    const axis = createAxis({ ...dates, x: point.x, y: point.y, label: $("[data-axis-label]", body).value.trim() || "Timeline", orientation: $("[data-axis-orientation]", body).value, mode: $("[data-axis-mode]", body).value, eras: csvList($("[data-axis-eras]", body).value), min: Number($("[data-axis-min]", body).value), max: Number($("[data-axis-max]", body).value), step: Number($("[data-axis-step]", body).value) }); canvas.refresh("axis"); close(axis); } }] });
}

function closeLayers() {
  renderLayers = null;
  $("#inspector").removeAttribute("data-layers");
  $("#layers-btn").setAttribute("aria-expanded", "false");
  selectionChanged();
  $("#layers-btn").focus({ preventScroll: true });
}

function toggleLayers() {
  if (renderLayers) { closeLayers(); return; }
  const root = $("#inspector");
  inspectedBoard = null;
  root.removeAttribute("data-board-settings");
  $("#settings-btn").setAttribute("aria-expanded", "false");
  $("#layers-btn").setAttribute("aria-expanded", "true");
  root.setAttribute("data-layers", "");
  renderLayers = mountLayers(root, canvas, closeLayers);
  updateActionStates();
}

function closeBoardSettings() {
  if (document.activeElement.closest(".board-inspector")) document.activeElement.blur();
  inspectedBoard = null;
  selectionChanged();
  $("#settings-btn").focus({ preventScroll: true });
}

function openBoardSettings(rulerOpen = false, focus = true) {
  const root = $("#inspector");
  renderLayers = null;
  root.removeAttribute("data-layers");
  $("#layers-btn").setAttribute("aria-expanded", "false");
  inspectedBoard = state.board;
  settingsSelection = selectionKey();
  root.setAttribute("data-board-settings", "");
  renderBoardInspector(root, {
    close: closeBoardSettings,
    agentEditor: () => showAgentEditor(agentTools),
    tour: () => { closeBoardSettings(); showTutorial({ force: true }); },
    refresh: () => canvas.refresh("inspector-live"),
    viewCenter: () => canvas.viewportCenter(),
  }, rulerOpen);
  $("#settings-btn").setAttribute("aria-expanded", "true");
  updateActionStates();
  if (focus) {
    const target = root.querySelector(rulerOpen ? ".board-ruler summary" : ".inspector-head h2");
    target.focus({ preventScroll: true });
    if (rulerOpen) target.scrollIntoView({ block: "nearest" });
    else root.scrollTop = 0;
  }
}

function showSettings() {
  if (inspectedBoard) closeBoardSettings();
  else openBoardSettings();
}

function createSelectedGroup() {
  const itemIds = topLevelSelection().filter((item) => state.board.nodes.includes(item) || state.board.groups.includes(item)).map((item) => item.id);
  if (!itemIds.length) return toast("Select items first", "Choose cards or frames, then create a frame.", "error");
  createGroup(itemIds, itemIds.length === 1 ? "New frame" : `${itemIds.length} related items`); canvas.refresh("group");
}

function ungroupSelection() {
  const groupIds = new Set([...state.selected].filter((id) => state.board.groups.some((group) => group.id === id)));
  if (!groupIds.size) return false;
  snapshot();
  const survivingParent = (id) => { let parentId = id; const seen = new Set(); while (parentId && groupIds.has(parentId) && !seen.has(parentId)) { seen.add(parentId); parentId = getGroup(parentId)?.parentId || null; } return parentId; };
  state.board.nodes.forEach((node) => { if (groupIds.has(node.groupId)) node.groupId = survivingParent(node.groupId); });
  state.board.groups.forEach((group) => { if (groupIds.has(group.parentId)) group.parentId = survivingParent(group.parentId); });
  state.board.groups = state.board.groups.filter((group) => !groupIds.has(group.id));
  state.selected.clear(); commit("ungroup", false); canvas.refresh("groups"); return true;
}

function selectAll() {
  state.selected = new Set([...state.board.nodes, ...state.board.groups, ...state.board.axes].filter((item) => !isEffectivelyHidden(item)).map((item) => item.id));
  state.selectedEdge = null; canvas.refreshSelection();
}

function clearSelection() {
  if (!state.selected.size && !state.selectedEdge) return false;
  state.selected.clear(); state.selectedEdge = null; canvas.refreshSelection(); return true;
}

function copyItems(transfer) {
  const count = copySelection(transfer);
  toast(count ? "Copied" : "Nothing to copy", count ? `${count} item${count === 1 ? "" : "s"} copied.` : "Select an item first.", count ? "success" : "error");
}

function cutItems(transfer) {
  const count = cutSelection(transfer);
  if (count) { canvas.refresh("cut"); toast("Cut", `${count} item${count === 1 ? "" : "s"} moved to the clipboard.`, "success"); }
  else toast("Nothing to cut", "Select an item first.", "error");
}

async function pasteItems(point, data, externalPoint = point) {
  try {
    const count = await pasteSelection(point, data, externalPoint);
    if (count === null) return;
    if (count) {
      canvas.refresh("paste");
      toast("Pasted", `${count} item${count === 1 ? "" : "s"} added.`);
    } else toast("Nothing to paste", "Copy a screenshot, text, a URL, or board items and paste on the canvas.", "error");
  } catch (error) { toast("Paste failed", error.message, "error"); }
}

function bindClipboard() {
  const viewport = $("#viewport");
  let pointer = null;
  viewport.addEventListener("pointerdown", (event) => {
    if (isTypingTarget(document.activeElement) && !event.target.closest("button,a,input,textarea,select,[contenteditable]")) viewport.focus({ preventScroll: true });
  }, true);
  viewport.addEventListener("pointermove", (event) => { pointer = { x: event.clientX, y: event.clientY }; });
  viewport.addEventListener("pointerleave", () => { pointer = null; });
  for (const type of ["copy", "cut", "paste"]) {
    document.addEventListener(type, (event) => {
      if (event.defaultPrevented || !event.clipboardData || isTypingTarget(event.target) || $(".modal-backdrop, dialog[open]") || event.target.closest?.(".tutorial-popover")) return;
      if (type === "paste") {
        const data = readPasteEvent(event.clipboardData);
        event.preventDefault();
        pasteItems(null, data, pointer ? canvas.screenToWorld(pointer) : canvas.viewportCenter());
      } else if (state.selected.size && !window.getSelection()?.toString()) {
        event.preventDefault();
        if (type === "copy") copyItems(event.clipboardData);
        else cutItems(event.clipboardData);
      }
    });
  }
}

function duplicateItems() {
  const count = duplicateSelection();
  if (count) { canvas.refresh("duplicate"); toast("Duplicated", `${count} item${count === 1 ? "" : "s"} added.`, "success"); }
  else toast("Nothing to duplicate", "Select an item first.", "error");
}

function nudgeSelection(dx, dy) {
  if (!translateSelection(dx, dy)) return;
  canvas.refresh("move");
  const movable = topLevelSelection().filter(item => !isEffectivelyLocked(item));
  canvas.setRulerTarget(movable.length === 1 ? movable[0] : selectionBounds(), true);
}

function showArrange() {
  const content = document.createElement("div"); content.className = "arrange-menu";
  const count = topLevelSelection().filter(item => !isEffectivelyLocked(item)).length;
  content.innerHTML = count < 2 ? tool("Network", "Arrange as tree", 'data-layout="tree"', true) : arrangeTools(count);
  const modal = openModal({ title: "Arrange selection", content });
  content.addEventListener("click", (event) => { const align = event.target.closest("[data-arrange]")?.dataset.arrange; const distribute = event.target.closest("[data-distribute]")?.dataset.distribute; const layout = event.target.closest("[data-layout]")?.dataset.layout; const count = align ? alignSelection(align) : distribute ? distributeSelection(distribute) : layout === "tree" ? arrangeTree() : layout ? autoLayoutSelection(layout) : 0; if (count) { modal.close(); canvas.refresh("arrange"); } });
}

function showSelectionEditor() {
  const content = document.createElement("div"); content.className = "selection-editor";
  const modal = openModal({ title: state.selectedEdge ? "Connection properties" : state.selected.size > 1 ? "Edit selection" : "Item properties", content });
  renderInspector(content, () => canvas.refresh("properties"), { ...inspectorActions, editRuler: () => { modal.close(); showRuler(); }, remove: () => { deleteSelection(); modal.close(); } });
}

function editSelected() {
  if (state.selected.size !== 1) return;
  const node = getNode([...state.selected][0]);
  if (isFreeText(node)) return editFreeText(canvas, null, node);
  if (isDrawing(node)) return showSelectionEditor();
  if (node && node.type !== "image") editTextNode(node, () => canvas.refresh("edit"));
}

function showShortcuts() {
  const shortcuts = [
    ["Select / multi-select / pan / connect", "V / M / H / C"], ["Pan canvas", "Right drag / one finger"], ["Trackpad or wheel pan", "Scroll"], ["Pointer-centered zoom", "Ctrl/Cmd + scroll"],
    ["Draw strokes, paths, or shapes", "D"], ["Place free text", "T"], ["Square or circle", "Shift + drag"], ["Marquee select", "Left drag / Multi tool"], ["Free path anchor", "Ctrl/Cmd + drag"], ["Snap rotation to 15°", "Shift + rotate"], ["Create item / upload", "N / U"], ["Add axis / capture", "A / P"],
    ["Move horizontally or vertically", "Shift + drag"], ["Move without snapping", "Ctrl/Cmd + drag"],
    ["Add or remove from selection", "Ctrl/Cmd + click"], ["Select all", "Ctrl/Cmd + A"], ["Copy / cut / paste", "Ctrl/Cmd + C / X / V"],
    ["Duplicate selection", "Ctrl/Cmd + D"], ["Group / ungroup", "Ctrl/Cmd + G / Shift + Ctrl/Cmd + G"],
    ["Find on board", "Ctrl/Cmd + K"],
    ["Undo / redo", "Ctrl/Cmd + Z / Shift + Ctrl/Cmd + Z"], ["Move selection", "Arrow keys (Shift = 10px)"],
    ["Delete / edit", "Delete / Enter"], ["Zoom in / out", "+ / −"], ["Reset / selection / fit", "1 / 2 / 0"],
    ["Layer backward / forward", "[ / ]"], ["Layers / bookmarks", "L / B"],
    ["Settings / export", "S / E"], ["Clear selection", "Escape"], ["Shortcut reference", "?"],
  ];
  const content = `<dl class="shortcut-list">${shortcuts.map(([label, key]) => `<dt>${escapeHtml(label)}</dt><dd>${escapeHtml(key)}</dd>`).join("")}</dl><p class="modal-copy">Touch: pinch with two fingers to zoom and pan, double-tap empty canvas to create, double-tap a text card to edit, and long-press for contextual actions. Larger handles appear automatically on touch screens.</p>`;
  openModal({ title: "Keyboard & touch controls", content, actions: [{ label: "Close", className: "primary", onClick: () => true }] });
}

function showBoardContext({ type, id, x, y, point }) {
  if (type === "canvas") {
    openContextMenu({ x, y, label: "Canvas actions", items: creationActions(point) });
    return;
  }
  const ruler = state.board.settings.ruler;
  const position = point[ruler.orientation];
  const rulerActions = [
    { label: "Bookmark here", action: () => bookmarkRulerHere(position) },
    { label: "Edit ruler", action: showRuler },
  ];
  if (type === "ruler") {
    openContextMenu({ x, y, label: "Timeline ruler actions", items: [
      ...rulerActions,
      { label: "Hide ruler", action: () => {
        snapshot("Hide canvas ruler");
        ruler.visible = false;
        commit("ruler", false);
        canvas.refresh("ruler-visibility");
      } },
    ] });
    return;
  }
  if (type === "edge") { state.selected.clear(); state.selectedEdge = id; }
  else if (!state.selected.has(id)) { state.selected.clear(); state.selected.add(id); state.selectedEdge = null; }
  canvas.refreshSelection();
  const node = type === "node" ? getNode(id) : null;
  const canGroup = [...state.selected].some((selectedId) => getNode(selectedId) || getGroup(selectedId));
  const canUngroup = [...state.selected].some((selectedId) => state.board.groups.some((group) => group.id === selectedId));
  const selectedGroup = type === "group" ? getGroup(id) : null;
  const clipboardItems = type !== "edge" ? [
    { label: "Copy", shortcut: "Ctrl+C", action: copyItems },
    { label: "Cut", shortcut: "Ctrl+X", action: cutItems },
    { label: "Paste here", shortcut: "Ctrl+V", action: () => pasteItems(point) },
    { label: "Duplicate", shortcut: "Ctrl+D", action: duplicateItems },
    { separator: true },
  ] : [];
  openContextMenu({ x, y, items: [
    ...(type === "axis" && getItem(id)?.mode === "ruler" ? [...rulerActions, { separator: true }] : []),
    { label: state.selected.size > 1 ? "Edit selection" : "Edit properties", action: showSelectionEditor },
    ...(node && node.type !== "image" ? [{ label: "Edit", shortcut: "Enter", action: editSelected }, { separator: true }] : []),
    ...(node ? [{ label: "Clean up children", disabled: isEffectivelyLocked(node) || !canCleanChildren(id), action: () => { cleanChildren(id); canvas.refresh("clean-children"); } },
      { label: "Arrange as tree", action: () => { arrangeTree(); canvas.refresh("arrange-tree"); } },
      { label: activeSkill() === id ? "Clear prerequisites" : "Highlight prerequisites", action: () => {
        state.selected = new Set([id]); togglePrerequisites(id); canvas.refreshSelection();
      } }] : []),
    ...(node || selectedGroup ? [{ label: "Save as template", action: nameTemplate }] : []),
    ...clipboardItems,
    { label: "Frame selection", shortcut: "Ctrl+G", disabled: !canGroup, action: createSelectedGroup },
    { label: "Remove frame", shortcut: "Ctrl+Shift+G", disabled: !canUngroup, action: ungroupSelection },
    { separator: true },
    ...(state.selected.size > 1 ? [{ label: "Arrange selection", action: showArrange }, { label: "Zoom to selection", shortcut: "2", action: () => canvas.zoomToSelection() }, { separator: true }] : []),
    ...(type !== "edge" ? [{ label: "Bring forward", shortcut: "]", action: () => { reorderSelected("forward"); canvas.refresh("layers"); } }, { label: "Send backward", shortcut: "[", action: () => { reorderSelected("backward"); canvas.refresh("layers"); } }, { separator: true }, { label: getItem(id)?.locked ? "Unlock" : "Lock", action: () => { setSelectedState("locked", !getItem(id)?.locked); canvas.refresh("lock"); } }, { label: "Hide", action: () => { setSelectedState("hidden", true); canvas.refresh("visibility"); } }] : []),
    ...(selectedGroup ? [{ label: selectedGroup.collapsed ? "Expand frame" : "Collapse frame", action: () => { toggleGroupCollapse(selectedGroup.id); canvas.refresh("group-collapse"); } }] : []),
    { separator: true },
    { label: "Delete", shortcut: "Delete", destructive: true, action: deleteSelection },
  ] });
}

function setTool(tool) {
  if ($(`[data-tool="${tool}"]`)?.disabled) return;
  if (tool === "group") return createSelectedGroup();
  if (tool === "axis") return showRuler();
  canvas.setTool(tool);
}

function updateActionStates() {
  if (!state.board) return;
  const items = [...state.board.nodes, ...state.board.groups, ...state.board.axes];
  const groupable = topLevelSelection().filter((item) => state.board.nodes.includes(item) || state.board.groups.includes(item));
  $("#undo-btn").disabled = !canUndo();
  $("#redo-btn").disabled = !canRedo();
  $("#arrange-btn").disabled = topLevelSelection().length < 2 && !getNode([...state.selected][0]);
  $("#search-btn").disabled = !items.length && !state.board.edges.length;
  $("#open-inspector").hidden = Boolean(inspectedBoard || renderLayers) || (!state.selected.size && !state.selectedEdge);
  $("#zoom-selection").disabled = !state.selected.size;
  $("[data-tool='group']").disabled = !groupable.length;
  $("[data-tool='connect']").disabled = !state.board.nodes.some((node) => !isEffectivelyHidden(node) && !isEffectivelyLocked(node));
  if (state.tool === "connect" && $("[data-tool='connect']").disabled) canvas?.setTool("select");
}

function showImportOptions() {
  const content = document.createElement("div");
  content.className = "create-menu";
  const modal = openModal({ title: "Import", content });
  for (const [label, detail, choose] of [
    ["Board backup", "Open a ZIP or board JSON to restore its contents.", () => $("#board-file-input").click()],
    ["Add files to this board", "Images, text, Markdown, CSV, or TSV.", () => chooseUpload(canvas.viewportCenter())],
  ]) {
    const button = document.createElement("button");
    button.className = "create-choice";
    button.innerHTML = `<strong>${label}</strong><span>${detail}</span>`;
    button.onclick = () => { modal.close(); choose(); };
    content.append(button);
  }
}

function bindToolbar() {
  $("#open-inspector").onclick = showSelectionEditor;
  $("[data-path-properties]").onclick = showSelectionEditor;
  $$('[data-tooltip]').forEach((button) => { if (!button.title) button.title = button.dataset.tooltip; });
  $$(".tool").forEach((button) => button.addEventListener("click", () => setTool(button.dataset.tool)));
  $("#create-fab").onclick = () => showCreateMenu();
  $("#search-btn").onclick = () => showSearch(canvas);
  bindBoardMenu({
    new: () => startNewBoard(canvas),
    open: id => switchBoard(canvas, id),
    manage: () => showBoardManager(canvas),
    import: showImportOptions,
    export: showExportOptions,
  });
  $("#arrange-btn").onclick = showArrange;
  $("#layers-btn").onclick = toggleLayers;
  $("#bookmarks-btn").onclick = () => showBookmarks(canvas);
  $("#settings-btn").onclick = showSettings;
  $("#shortcuts-btn").onclick = showShortcuts;
  $("#undo-btn").onclick = () => { if (undo()) canvas.refresh("history"); };
  $("#redo-btn").onclick = () => { if (redo()) canvas.refresh("history"); };
  $("#zoom-in").onclick = () => canvas.zoomBy(1.2); $("#zoom-out").onclick = () => canvas.zoomBy(1 / 1.2);
  $("#zoom-reset").onclick = () => canvas.resetZoom(); $("#zoom-fit").onclick = () => canvas.fitBoard();
  $("#zoom-selection").onclick = () => canvas.zoomToSelection();
  $("#board-title").addEventListener("focus", () => snapshot());
  $("#board-title").addEventListener("input", (event) => { state.board.title = event.target.value; commit("title", false); });
  $("#file-input").addEventListener("change", async (event) => { if (event.target.files.length) await importFiles(event.target.files, pendingImportPoint || canvas.viewportCenter()); event.target.value = ""; pendingImportPoint = null; canvas.refresh("import"); });
  $("#board-file-input").addEventListener("change", async (event) => { const file = event.target.files[0]; event.target.value = ""; if (file) await restoreBoardFile(file, canvas); });
  updateActionStates();
}

function bindDragDrop() {
  const viewport = $("#viewport");
  ["dragenter", "dragover"].forEach((type) => viewport.addEventListener(type, (event) => { if ([...event.dataTransfer.types].includes("Files")) { event.preventDefault(); viewport.classList.add("drag-over"); } }));
  ["dragleave", "drop"].forEach((type) => viewport.addEventListener(type, (event) => { event.preventDefault(); viewport.classList.remove("drag-over"); }));
  viewport.addEventListener("drop", async (event) => { const point = canvas.screenToWorld({ x: event.clientX, y: event.clientY }); await importFiles(event.dataTransfer.files, point); canvas.refresh("import"); });
}

function bindKeyboard() {
  document.addEventListener("keydown", (event) => {
    if (event.target.closest?.(".modal-backdrop,dialog,.context-menu,.tutorial-popover")) return;
    if (renderLayers && event.key === "Escape") { event.preventDefault(); closeLayers(); return; }
    if (event.target.closest?.(".layers-inspector") && !event.ctrlKey && !event.metaKey) {
      if (!isTypingTarget(event.target) && event.key.toLowerCase() === "l") closeLayers();
      return;
    }
    if (inspectedBoard && event.key === "Escape") { event.preventDefault(); closeBoardSettings(); return; }
    if (event.target.closest?.(".board-inspector") && !event.ctrlKey && !event.metaKey) {
      if (!isTypingTarget(event.target) && event.key.toLowerCase() === "s") closeBoardSettings();
      return;
    }
    if (["Enter", " "].includes(event.key) && event.target.closest?.("button")) return;
    if (event.code === "Space" && !isTypingTarget(event.target)) { event.preventDefault(); canvas.setSpace(true); }
    if (isTypingTarget(event.target)) return;
    const command = event.ctrlKey || event.metaKey;
    const key = event.key.toLowerCase();
    if (command && key === "z") { event.preventDefault(); event.shiftKey ? redo() : undo(); canvas.refresh("history"); return; }
    if (command && key === "y") { event.preventDefault(); redo(); canvas.refresh("history"); return; }
    if (command && key === "a") { event.preventDefault(); selectAll(); return; }
    if (command && ["c", "x", "v"].includes(key)) return; // Let the browser dispatch clipboard events.
    if (command && key === "d") { event.preventDefault(); duplicateItems(); return; }
    if (command && key === "g") { event.preventDefault(); event.shiftKey ? ungroupSelection() : createSelectedGroup(); return; }
    if (command && key === "k") { event.preventDefault(); showSearch(canvas); return; }
    if (key === "]") { event.preventDefault(); reorderSelected(event.shiftKey ? "front" : "forward"); canvas.refresh("layers"); return; }
    if (key === "[") { event.preventDefault(); reorderSelected(event.shiftKey ? "back" : "backward"); canvas.refresh("layers"); return; }
    if (["Backspace", "Delete"].includes(event.key)) { event.preventDefault(); deleteSelection(); return; }
    if (event.key === "Escape" && ["draw","free-text"].includes(state.tool)) { canvas.setTool("select"); return; }
    if (event.key === "Escape") { closeContextMenu(); if (!clearSelection()) setTool("select"); return; }
    if (event.key === "Enter") { event.preventDefault(); editSelected(); return; }
    if (["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown"].includes(event.key)) {
      event.preventDefault(); const amount = event.shiftKey ? 10 : 1;
      nudgeSelection(event.key === "ArrowLeft" ? -amount : event.key === "ArrowRight" ? amount : 0, event.key === "ArrowUp" ? -amount : event.key === "ArrowDown" ? amount : 0); return;
    }
    if (["+", "="].includes(event.key)) { event.preventDefault(); canvas.zoomBy(1.2); return; }
    if (["-", "_"].includes(event.key)) { event.preventDefault(); canvas.zoomBy(1 / 1.2); return; }
    const toolKeys = { v: "select", m: "multi", h: "hand", c: "connect", d: "draw", t: "free-text" };
    if (toolKeys[key]) setTool(toolKeys[key]);
    if (key === "g") createSelectedGroup();
    if (key === "a") showAxisDialog();
    if (key === "n") showCreateMenu();
    if (key === "u") chooseUpload(canvas.viewportCenter());
    if (key === "p") setTool("capture");
    if (key === "s") showSettings();
    if (key === "l") toggleLayers();
    if (key === "b") showBookmarks(canvas);
    if (key === "e") showExportOptions();
    if (key === "?") showShortcuts();
    if (event.key === "1") canvas.resetZoom();
    if (event.key === "2") canvas.zoomToSelection();
    if (event.key === "0") canvas.fitBoard();
  });
  document.addEventListener("keyup", (event) => { if (event.code === "Space") canvas.setSpace(false); });
}

async function start() {
  const url = new URL(location.href);
  const starter = url.searchParams.get("new");
  const example = url.searchParams.get("example");
  if (example !== null) {
    const { copyExample } = await import("./historical-boards.js");
    await copyExample(example, url.searchParams.get("layout"));
    url.searchParams.delete("layout");
    url.searchParams.delete("example");
    url.searchParams.delete("new");
    history.replaceState(history.state, "", url);
  }
  const previous = state.board || await loadBoard(undefined, { createIfMissing: false });
  let created;
  if (example === null && (!previous || starter !== null)) {
    created = await showNewBoard(starter || "blank");
    if (!previous && !created) { location.replace("../"); return; }
    if (starter !== null) {
      url.searchParams.delete("new");
      history.replaceState(history.state, "", url);
    }
  }
  $("#board-title").value = state.board.title;
  canvas = new InfiniteCanvas({ onSelection: selectionChanged, onCreate: showCreateMenu, onContext: showBoardContext, onCapture: (region) => captureRegion(region).catch((error) => toast("Capture failed", error.message, "error")), onEditNode: (node) => isFreeText(node) ? editFreeText(canvas, null, node) : isDrawing(node) ? showSelectionEditor() : node.type !== "image" && editTextNode(node, () => canvas.refresh("edit")) });
  onSaveStatus((status, error) => { const element = $("#save-status"); element.textContent = status === "saving" ? "Saving locally…" : status === "error" ? "Save failed" : "Saved locally"; element.classList.toggle("saving", status === "saving"); element.classList.toggle("error", status === "error"); element.title = status === "error" ? error?.message || "Local save failed" : ""; });
  bindToolbar(); bindDragDrop(); bindClipboard(); bindKeyboard(); subscribe((reason) => { if (reason === "viewport") return; if (reason === "bookmarks") canvas.paintRulers(); if (reason === "history") $("#board-title").value = state.board.title; updateActionStates(); }); canvas.init();
  if (created && (created.nodes.length || created.groups.length || created.axes.length)) canvas.fitBoard();
  document.querySelector("#example-loading").hidden = true;
  document.querySelector("#viewport").removeAttribute("aria-busy");
  agentTools = installAgentTools(canvas);
  setTimeout(() => showTutorialOnce(), 420);
  if (!state.board.nodes.length && !state.board.axes.length) toast("Board ready", "Double-click, right-click, or long-press anywhere to create.");
}

start().catch((error) => {
  document.body.innerHTML = `<main style="padding:2rem;color:white"><h1>Infinite Whiteboard could not start</h1><p>${escapeHtml(error.message)}</p><button type="button">Try again</button></main>`;
  document.querySelector("main button").onclick = () => location.reload();
});
