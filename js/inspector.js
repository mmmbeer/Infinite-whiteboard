import { isFreeText, fontFamilies, fontFamily, fontSize, fitFreeText, usesNaturalWidth } from "./free-text.js";
import { isDrawing, isOutline } from "./drawing.js";
import { bindWaypointFields, waypointFields } from "./waypoint-editor.js";
import { chooseIcon, iconControl } from "./board-icons.js";
import { nameTemplate } from "./templates.js";
import { frameAppearance, frameStyles, nodeStyles, pathTypes } from "./appearance.js";
import { bindColorPicker, colorPicker } from "./color-picker.js";
import { tool } from "./icons.js";
import { canCleanChildren, cleanChildren } from "./clean-children.js";
import { activeSkill, arrangeTree, togglePrerequisites } from "./skill-tree.js";
import { bindTimelineControls, eventFields, timelineFields } from "./timeline-controls.js";
import { initializeTimeline } from "./timeline.js";
import { state, commit, snapshot } from "./state.js";
import { $, clamp, csvList, escapeHtml } from "./utils.js";
import { confirmDialog, promptDialog } from "./ui.js";
import { renderMarkdown } from "./markdown.js";
import { openMarkdownEditor } from "./markdown-editor.js";
import { alignSelection, autoLayoutSelection, distributeSelection } from "./arrange.js";
import { reorderSelected, setSelectedState } from "./item-actions.js";
import { attachNodeToAxis, detachNodeFromAxis, nearestAxisValue, reflowAxis } from "./axis-bindings.js";
import { ancestorGroups, descendantGroupIds, getItem, isEffectivelyHidden, isEffectivelyLocked, selectedItems, topLevelSelection } from "./item-tree.js";
import { redirectEndpoint } from "./connections.js";

function findSelected() {
  const id = [...state.selected][0]; if (!id) return null;
  const item = getItem(id); if (!item) return null;
  return { kind: state.board.nodes.includes(item) ? "node" : state.board.groups.includes(item) ? "group" : "axis", item };
}

function field(label, key, value, multiline = false, type = "text", placeholder = "") {
  if (type === "color") return `<div class="field"><span>${label}</span>${colorPicker(state.board.settings, value, key, label)}</div>`;
  const text = escapeHtml(type === "number" && Number.isFinite(value) ? Number(value.toFixed(2)) : value ?? "");
  const control = multiline ? `<textarea data-field="${key}" rows="2">${text}</textarea>`
    : `<input type="${type}" data-field="${key}" value="${text}"${placeholder ? ` placeholder="${escapeHtml(placeholder)}"` : ""}>`;
  return `<label class="field"><span>${escapeHtml(label)}</span>${control}</label>`;
}

function selectField(label, key, options, value, help = "") {
  return `<label class="field"><span>${escapeHtml(label)}</span><select aria-label="${escapeHtml(label)}" data-field="${key}"${help ? ` aria-description="${escapeHtml(help)}"` : ""}>${options.map(([v, text]) =>
    `<option value="${escapeHtml(v)}" ${String(value ?? "") === String(v) ? "selected" : ""}>${escapeHtml(text)}</option>`).join("")}</select>${help ? `<small class="field-help">${escapeHtml(help)}</small>` : ""}</label>`;
}

const row = (...fields) => `<div class="property-row">${fields.join("")}</div>`;
const section = (...fields) => `<section class="property-section">${fields.join("")}</section>`;
const toolsRow = (label, buttons) => `<div class="property-tools" role="group" aria-label="${label}"><span>${label}</span><div>${buttons}</div></div>`;
const metadata = item => row(field("Category", "category", item.category), field("Tags", "tags", item.tags?.join(", "), false, "text", "work, ideas"));
const size = item => `<div class="dimension-fields" role="group" aria-label="Size in board pixels">
  ${field("Width", "w", item.w, false, "number")}${field("Height", "h", item.h, false, "number")}
</div>`;
const color = item => field("Color", "color", item.color, false, "color");

function frameMembership(nodes, bulk = false) {
  if (!nodes.length) return "";
  const frames = state.board.groups.filter(frame => !frame.hidden || (!bulk && frame.id === nodes[0].groupId));
  if (!frames.length) return "";
  const options = [["", "Ungrouped"], ...frames.map(frame => [frame.id, frame.title || "Untitled frame"])];
  if (bulk) options.unshift(["__keep", "Keep current frames"]);
  return selectField(bulk ? "Group cards in frame" : "Group card in frame", bulk ? "bulkGroup" : "groupId", options,
    bulk ? "__keep" : nodes[0].groupId, "Cards move with their frame and hide when it collapses.");
}

function inspectorHead(title, locked, { edge = false, duplicate = true } = {}) {
  const lock = tool(locked ? "LockOpen" : "LockKeyhole", locked ? "Unlock" : "Lock", "data-lock");
  const hide = tool("EyeOff", "Hide", "data-hide");
  const copy = duplicate ? tool("Copy", "Duplicate selection", "data-duplicate") : "";
  const del = tool("Trash2", edge ? "Delete path" : "Delete selection", "data-delete");
  return `<header class="inspector-head"><h2>${escapeHtml(title)}</h2><div class="head-tools">${lock}${hide}${copy}${del}</div></header>`;
}

const templateTool = () => tool("Bookmark", "Save as template", "data-save-template");
const groupTool = (label = "Group selection") => tool("Group", label, "data-frame-selection");
const ungroupTool = () => tool("Ungroup", "Ungroup selection", "data-unframe-selection");

function nodeInspector(node) {
  if (isFreeText(node)) {
    return inspectorHead("Free text", isEffectivelyLocked(node)) +
      section(field("Text", "content", node.content, true), selectField("Font", "fontFamily", fontFamilies.map(face => [face,face]), fontFamily(node)),
        row(field("Font size", "fontSize", fontSize(node), false, "number"), selectField("Alignment", "textAlign", [["left","Left"],["center","Center"],["right","Right"]], node.textAlign || "left")),
        row(selectField("Weight", "bold", [["false","Regular"],["true","Bold"]], Boolean(node.bold)),
          selectField("Style", "italic", [["false","Upright"],["true","Italic"]], Boolean(node.italic))), color(node)) +
      section(size(node), toolsRow("Organize",templateTool() + groupTool()), frameMembership([node]));
  }
  if (isDrawing(node)) {
    return inspectorHead(node.shape === "freehand" ? "Freehand stroke" : isOutline(node.shape) ? "Shape" : "Drawn path", isEffectivelyLocked(node)) +
      section(toolsRow("Organize", templateTool() + groupTool()), frameMembership([node])) +
      section(field("Title", "title", node.title), node.shape === "freehand" ? `<label class="field"><span>Smoothing</span><input type="range" data-field="smoothing" min="0" max="100" value="${Number(node.smoothing) || 0}"></label>` : isOutline(node.shape) ? field("Label", "content", node.content) : "",
        field("Description", "description", node.description, true), size(node), color(node), metadata(node));
  }
  const axis = state.board.axes.find(a => a.id === node.axisBinding?.axisId);
  const axes = [["", axis ? "Detach from axis" : "Not attached"], ...state.board.axes.filter(a => !a.hidden && a.mode !== "ruler").map(a => [a.id, a.label])];
  const trace = activeSkill() === node.id;
  const content = node.type === "markdown" ? `<div class="field"><div class="field-heading"><span>Markdown</span>${tool("Pencil", "Edit Markdown", "data-edit-markdown")}</div><div class="markdown-inspector-preview node-markdown">${renderMarkdown(node.content)}</div></div>`
    : node.type === "image" ? "" : node.type === "link" ? field("URL", "content", node.content, false, "url") : field("Text", "content", node.content, true);
  const axisValue = axis?.mode === "date" ? eventFields(node, axis) : axis?.mode === "eras" ?
    selectField("Era", "axisValue", axis.eras.map(v => [v, v]), node.axisBinding.value) :
    axis ? field("Axis value", "axisValue", node.axisBinding.value, false, "number") : "";
  const binding = axes.length > 1 || axis ? section(selectField("Attach to axis", "axisId", axes, axis?.id), axisValue,
    axis && axis.mode !== "date" ? `<label class="check-field"><input type="checkbox" data-axis-snap ${node.axisBinding.snap !== false ? "checked" : ""}> Keep snapped to axis</label>` : "") : "";
  return inspectorHead(`${node.type} card`, isEffectivelyLocked(node)) +
    section(toolsRow("Organize", templateTool() + groupTool("Create frame around card") + tool("Rows3", "Clean up children", `data-clean-children ${canCleanChildren(node.id) ? "" : "disabled"}`) + tool("Network", "Arrange as tree", "data-tree") +
      tool("GitPullRequest", trace ? "Clear prerequisites" : "Highlight prerequisites", `data-trace aria-pressed="${trace}"`)), frameMembership([node])) +
    section(field("Title", "title", node.title), content, field("Description", "description", node.description, true)) +
    section(size(node), selectField("Node style", "nodeStyle", [["inherit","Board default"], ...nodeStyles], node.nodeStyle || "inherit"), color(node), iconControl(node), metadata(node)) + binding;
}

function groupInspector(group) {
  const invalid = descendantGroupIds(group.id); invalid.add(group.id);
  const parents = [["", "Top level"], ...state.board.groups.filter(g => !invalid.has(g.id) && !g.hidden).map(g => [g.id, g.title])];
  const styles = frameStyles.map(([id, name]) => {
    const preview = frameAppearance({ frameStyle: id, parentId: group.parentId });
    return `<label class="frame-style-choice">
      <input type="radio" name="frame-style" data-field="frameStyle" value="${id}" ${frameAppearance(group).id === id ? "checked" : ""}>
      <i aria-hidden="true" style="--line-style:${preview.line};--width:${Math.min(3, preview.width)}px;--radius:${preview.radius / 3}px;--tint:${preview.tint}%"></i>
      <span>${escapeHtml(name)}</span></label>`;
  }).join("");
  return inspectorHead("Frame", isEffectivelyLocked(group)) +
    section(toolsRow("Organize", templateTool() + groupTool("Wrap in a new frame") + ungroupTool() + tool(group.collapsed ? "ChevronsUpDown" : "ChevronsDownUp",
      group.collapsed ? "Expand frame" : "Collapse frame", "data-group-collapse")),
      selectField("Parent frame", "parentId", parents, group.parentId)) +
    section(field("Title", "title", group.title), field("Description", "description", group.description, true)) +
    section(`<form class="frame-style-form"><fieldset class="frame-style-options"><legend>Frame style</legend><div>${styles}</div></fieldset></form>`, color(group), iconControl(group)) +
    section(`<label class="field"><span>Sizing</span><select data-group-fixed>
      <option value="fit" ${group.manualSize ? "" : "selected"}>Fit to contents</option>
      <option value="fixed" ${group.manualSize ? "selected" : ""}>Fixed size</option></select></label>`,
      size(group), metadata(group));
}

function axisInspector(axis) {
  if (axis.mode === "ruler") {
    return inspectorHead("Timeline ruler", isEffectivelyLocked(axis)) +
      section(field("Label", "label", axis.label), field("Length (board px)", "length", axis.length, false, "number"), color(axis),
        tool("Ruler", "Edit canvas scale", "data-ruler-settings", true));
  }
  const scaleFields = axis.mode === "date" ? timelineFields(axis) : axis.mode === "number" ?
    row(...[["Minimum","min"], ["Maximum","max"], ["Step","step"]].map(([label, key]) => field(label, key, axis[key], false, "number"))) :
    field("Eras (comma separated)", "eras", axis.eras.join(", "));
  return inspectorHead("Axis", isEffectivelyLocked(axis)) +
    section(field("Label", "label", axis.label), row(selectField("Orientation", "orientation", [["x", "Horizontal"], ["y", "Vertical"]], axis.orientation),
      selectField("Scale", "mode", [["eras", "Eras / stages"], ["number", "Numeric values"], ["date", "Calendar dates"]], axis.mode)),
      field("Length", "length", axis.length, false, "number"), color(axis)) + section(scaleFields);
}

function endpointFields(edge, end, label) {
  const opposite = end === "from" ? "to" : "from";
  const nodes = state.board.nodes.filter(n => n.id === edge[end] || (n.id !== edge[opposite] && !isEffectivelyHidden(n) && !isEffectivelyLocked(n)))
    .map(n => [n.id, n.title || "Untitled"]);
  const offset = Math.round((edge[end + "Offset"] ?? .5) * 1000) / 10;
  return `<div class="endpoint-row">${selectField(label, end, nodes, edge[end])}
    ${selectField(label + " side", end + "Anchor", [["n","Top"],["e","Right"],["s","Bottom"],["w","Left"]], edge[end + "Anchor"])}
    <label class="field"><span>Position</span><input type="number" min="0" max="100" step="0.1" aria-label="${label} position (%)" data-field="${end}Offset" value="${offset}" title="Position along this edge (%)"></label></div>`;
}

function edgeInspector(edge) {
  return inspectorHead("Connection", edge.locked, { edge: true, duplicate: false }) +
    section(field("Label", "label", edge.label), selectField("Line style", "style", [["solid","Solid"],["dashed","Dashed"],["dotted","Dotted"],["dash-dot","Dash-dot"],["long-dash","Long dash"]], edge.style), color(edge),
      row(selectField("Direction", "direction", [["none","No arrows"],["forward","Forward"],["backward","Backward"],["both","Both directions"]], edge.direction),
        selectField("Path", "connectionType", [["inherit","Board default"], ...pathTypes], edge.connectionType))) +
    section(waypointFields(edge)) + section(endpointFields(edge, "from", "Source"), endpointFields(edge, "to", "Destination")) + section(metadata(edge));
}

const alignTools = [
  ["left","AlignStartVertical","Align left"], ["center","AlignCenterVertical","Align horizontal centers"], ["right","AlignEndVertical","Align right"],
  ["top","AlignStartHorizontal","Align top"], ["middle","AlignCenterHorizontal","Align vertical centers"], ["bottom","AlignEndHorizontal","Align bottom"],
];
const spacingTools = [["x","AlignHorizontalSpaceBetween","Equal horizontal spacing"], ["y","AlignVerticalSpaceBetween","Equal vertical spacing"]];
const layoutTools = [["grid","LayoutGrid","Grid layout"], ["horizontal","Columns3","Horizontal layout"], ["vertical","Rows3","Vertical layout"], ["tree","Network","Arrange as tree"]];
const orderTools = [["back","SendToBack","Send to back"], ["backward","ArrowDown","Send backward"], ["forward","ArrowUp","Bring forward"], ["front","BringToFront","Bring to front"]];
const toolSet = (name, entries, disabled = false) => entries.map(([value, glyph, label]) =>
  tool(glyph, label, `data-${name}="${value}" ${disabled ? "disabled" : ""}`)).join("");

export function arrangeTools(count) {
  return toolsRow("Align", toolSet("arrange", alignTools, count < 2)) + toolsRow("Distribute", toolSet("distribute", spacingTools, count < 3)) +
    toolsRow("Layout", toolSet("layout", layoutTools, count < 2));
}

function bulkInspector(items) {
  const nodes = items.filter(i => state.board.nodes.includes(i));
  const frames = items.filter(i => state.board.groups.includes(i));
  const count = topLevelSelection().filter(i => !isEffectivelyLocked(i)).length;
  return inspectorHead(`${items.length} selected`, items.every(i => i.locked)) +
    section(arrangeTools(count), `<div class="organization-tools">${toolsRow("Stack", toolSet("order", orderTools))}
      ${nodes.length || frames.length ? toolsRow("Frame", groupTool() + (frames.length ? ungroupTool() : "")) : ""}</div>`, frameMembership(nodes, true)) +
    section(row(field("Set category", "bulkCategory", ""), field("Add tags", "bulkTags", "")),
      nodes.length ? field("Card color", "bulkColor", nodes[0].color, false, "color") : "");
}

function bindItemFields(root, item, kind, onChange, rerender) {
  root.querySelectorAll("[data-field]").forEach((control) => {
    const endpoint = kind === "edge" && /^(from|to)(Anchor|Offset)?$/.exec(control.dataset.field);
    if (endpoint) {
      control.addEventListener("change", () => {
        const [, end, part] = endpoint;
        if (part !== "Offset" || (control.value !== "" && Number.isFinite(control.valueAsNumber))) {
          redirectEndpoint(item, end, {
            nodeId: part ? item[end] : control.value,
            anchor: part === "Anchor" ? control.value : item[end + "Anchor"],
            offset: part === "Offset" ? clamp(control.valueAsNumber / 100, 0, 1) : item[end + "Offset"],
          });
        }
        onChange();
        rerender();
      });
      return;
    }
    const discrete = control.tagName === "SELECT" || control.type === "color" || control.type === "radio";
    let editing = false;
    control.addEventListener("blur", () => { editing = false; });
    control.addEventListener(discrete ? "change" : "input", () => {
      if (!editing) snapshot("Before inspector edit");
      editing = !discrete;
      const key = control.dataset.field; let value = control.value;
      const refit = isFreeText(item) && ["content", "fontFamily", "fontSize", "bold", "italic", "w"].includes(key);
      const fitWidth = refit && key !== "w" && usesNaturalWidth(item);
      if (key === "smoothing") value = clamp(Number(value) || 0,0,100);
      if (key === "bold" || key === "italic") value = value === "true";
      if (key === "fontSize") {
        value = clamp(Number(value) || 8,8,320);
        if (!fitWidth) item.w = Math.max(40, item.w * value / fontSize(item));
      }
      if (["w", "h", "length"].includes(key)) value = Math.max(40, Number(value) || 40);
      if (["min", "max", "step"].includes(key)) value = Number(value) || 0;
      if (["tags", "eras"].includes(key)) value = csvList(value);
      if (kind === "node" && key === "axisId") {
        const axis = state.board.axes.find((entry) => entry.id === value); if (axis) attachNodeToAxis(item, axis, axis.mode === "date" ? axis.startDate : axis.mode === "number" ? axis.min : axis.eras[0], true); else detachNodeFromAxis(item);
      } else if (kind === "node" && key === "axisValue") {
        const axis = state.board.axes.find((entry) => entry.id === item.axisBinding?.axisId); if (axis) attachNodeToAxis(item, axis, value, item.axisBinding.snap);
      } else if (kind === "axis" && key === "mode" && item.mode !== value) {
        const positions = state.board.nodes.filter(n => n.axisBinding?.axisId === item.id)
          .map(node => [node, {x: node.x + node.w / 2, y: node.y + node.h / 2}]);
        item.mode = value;
        if (value === "date") initializeTimeline(item);
        for (const [node, center] of positions) {
          attachNodeToAxis(node, item, nearestAxisValue(item, center) ?? "");
        }
      } else if (kind === "node" && ["w", "h"].includes(key) && item.axisBinding?.laneId) {
        item.axisBinding[key === "w" ? "baseW" : "baseH"] = value;
        reflowAxis(item.axisBinding.axisId);
      } else item[key] = value || (["groupId", "parentId"].includes(key) ? null : value);
      if (refit) {
        const syncSize = () => {
          for (const dim of ["w", "h"]) {
            const input = root.querySelector(`[data-field="${dim}"]`);
            if (input && input !== document.activeElement) input.value = Math.round(item[dim]);
          }
        };
        fitFreeText(item, fitWidth, () => { if (root.contains(control)) syncSize(); onChange(); });
        syncSize();
        if (key === "content") item.title = String(item.content).trim().split("\n",1)[0].slice(0,80) || "Free text";
      }
      if (kind === "axis") { item.step = Math.max(0.0001, Number(item.step) || 1); if (item.max <= item.min) item.max = item.min + item.step; reflowAxis(item.id); }
      if (kind === "group" && ["w", "h"].includes(key)) {
        item.manualSize = true;
        root.querySelector("[data-group-fixed]").value = "fixed";
      }
      if (kind === "group" && key === "color") root.style.setProperty("--preview-color", item.color);
      commit("inspector", false); onChange();
      if (["groupId", "parentId", "axisId", "mode", "orientation", "from", "to"].includes(key)) rerender?.();
    });
  });
}

function bindBulk(root, items, onChange) {
  root.addEventListener("change", event => {
    const key = event.target.dataset.field;
    const value = event.target.value.trim();
    if (!key || (!value && key === "bulkTags") || value === "__keep") return;
    snapshot("Edit selection properties");
    for (const item of items) {
      if (isEffectivelyLocked(item)) continue;
      if (key === "bulkCategory") item.category = value;
      if (key === "bulkTags") item.tags = [...new Set([...(item.tags || []), ...csvList(value)])];
      if (state.board.nodes.includes(item)) {
        if (key === "bulkGroup") item.groupId = value || null;
        if (key === "bulkColor") item.color = value;
      }
    }
    if (key === "bulkTags") event.target.value = "";
    commit("bulk-edit", false); onChange();
  });
  root.addEventListener("click", (event) => {
    const align = event.target.closest("[data-arrange]")?.dataset.arrange; const distribute = event.target.closest("[data-distribute]")?.dataset.distribute; const layout = event.target.closest("[data-layout]")?.dataset.layout; const order = event.target.closest("[data-order]")?.dataset.order;
    if (align) alignSelection(align); if (distribute) distributeSelection(distribute); if (layout === "tree") arrangeTree(); else if (layout) autoLayoutSelection(layout); if (order) reorderSelected(order);
    if (align || distribute || layout || order) onChange();
  });
}

export function renderInspector(root, onChange, actions) {
  const edge = state.selectedEdge && state.board.edges.find(item => item.id === state.selectedEdge);
  const items = selectedItems({ includeHidden: true });
  const rerender = () => renderInspector(root, onChange, actions);
  if (!edge && !items.length) { root.replaceChildren(); return; }
  const bulk = !edge && items.length > 1;
  const selected = findSelected();
  const item = edge || selected.item;
  const kind = edge ? "edge" : selected.kind;
  const content = document.createElement("div");
  content.className = "property-sheet";
  if (!bulk && ["node", "group"].includes(kind)) content.classList.add("compact-inspector", kind === "node" ? "card-inspector" : "frame-inspector");
  if (kind === "group") content.style.setProperty("--preview-color", item.color || "#cbd2d0");
  content.innerHTML = bulk ? bulkInspector(items) : edge ? edgeInspector(edge) : kind === "node" ? nodeInspector(item) : kind === "group" ? groupInspector(item) : axisInspector(item);
  root.replaceChildren(content);
  bindColorPicker(content);
  const bind = (selector, action) => content.querySelector(selector)?.addEventListener("click", action);
  bind("[data-save-template]", nameTemplate);
  bind("[data-choose-icon]", () => chooseIcon(item.icon, id => {
    if (isEffectivelyLocked(item) || (item.icon || "") === id) return;
    snapshot("Change icon"); item.icon = id; commit("icon", false); onChange(); rerender();
  }));
  bind("[data-ruler-settings]", actions.editRuler);
  bind("[data-frame-selection]", () => { actions.group(); rerender(); });
  bind("[data-unframe-selection]", () => { actions.ungroup(); rerender(); });
  bind("[data-duplicate]", () => { actions.duplicate(); rerender(); });
  bind("[data-delete]", async () => {
    if (await confirmDialog({ title: "Delete selection?", message: "Remove the selected items and their connected paths from this board?", confirmLabel: "Delete", destructive: true })) actions.remove();
  });
  bind("[data-lock]", () => {
    if (bulk) setSelectedState("locked", !items.every(i => i.locked));
    else {
      snapshot(); item.locked = !isEffectivelyLocked(item);
      if (!item.locked) ancestorGroups(item.groupId || item.parentId).forEach(g => { g.locked = false; });
      commit("locked", false);
    }
    onChange(); rerender();
  });
  bind("[data-hide]", () => {
    if (bulk) setSelectedState("hidden", true);
    else { snapshot(); item.hidden = true; state.selected.clear(); state.selectedEdge = null; commit("hidden", false); }
    onChange(); rerender();
  });
  if (bulk) { bindBulk(content, items, onChange); return; }
  if (isEffectivelyLocked(item)) root.querySelectorAll("[data-choose-icon],[data-edit-markdown],[data-clean-children],[data-tree],[data-frame-selection],[data-unframe-selection],[data-swatch],[data-field],[data-axis-snap],[data-group-fixed],[data-group-collapse],[data-date],[data-event-lane],[data-lane-name],[data-add-lane],[data-remove-lane],[data-add-dated]").forEach((control) => { control.disabled = true; });
  if (kind === "node" && item.axisBinding?.endDate && item.axisBinding.laneId) {
    const axis = state.board.axes.find(a => a.id === item.axisBinding.axisId);
    const along = axis?.orientation === "x" ? "w" : "h";
    const control = root.querySelector(`[data-field="${along}"]`);
    control.disabled = true;
    control.title = "The start and end dates set this dimension.";
  }
  if (edge) bindWaypointFields(content, edge, () => { onChange(); rerender(); });
  bindItemFields(content, item, kind, onChange, rerender);
  bind("[data-clean-children]", () => { cleanChildren(item.id); onChange(); });
  root.querySelector("[data-tree]")?.addEventListener("click", () => { arrangeTree(); onChange(); });
  root.querySelector("[data-trace]")?.addEventListener("click", () => { togglePrerequisites(item.id); onChange(); rerender(); });
  bindTimelineControls(root, item, kind, onChange, rerender);
  root.querySelector("[data-group-fixed]")?.addEventListener("change", (event) => { snapshot(); item.manualSize = event.target.value === "fixed"; commit("frame-size", false); onChange(); rerender(); });
  root.querySelector("[data-group-collapse]")?.addEventListener("click", () => { snapshot(); item.collapsed = !item.collapsed; commit("group-collapse", false); onChange(); rerender(); });
  root.querySelector("[data-axis-snap]")?.addEventListener("change", (event) => { snapshot(); item.axisBinding.snap = event.target.checked; commit("axis-binding", false); onChange(); });
  $("[data-edit-markdown]", root)?.addEventListener("click", () => editTextNode(item, () => { onChange(); rerender(); }));
}

export async function editTextNode(node, onChange) {
  const value = node.type === "markdown" ? await openMarkdownEditor({ title: "Edit Markdown", value: node.content, confirmLabel: "Update" }) : await promptDialog({ title: "Edit text", label: "Text", value: node.content, multiline: true, confirmLabel: "Update" });
  if (value === null) return; snapshot(); node.content = value; commit("edit", false); onChange();
}
