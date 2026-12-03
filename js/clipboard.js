import { showTableImport } from "./table-dialog.js";
import { shiftWaypoints } from "./waypoint-data.js";
import { detachNodeFromAxis } from "./axis-bindings.js";
import { addNode, commit, snapshot, state } from "./state.js";
import { boundsOf, uid, webUrl } from "./utils.js";
import { descendantGroupIds } from "./item-tree.js";
import { importFiles } from "./importer.js";

const FORMAT = "infinite-whiteboard-selection-v1";
let clipboard = null;
let pasteCount = 0;

export function selectedPayload() {
  const selectedIds = new Set(state.selected);
  const rootGroupIds = state.board.groups.filter((group) => selectedIds.has(group.id)).map((group) => group.id);
  const groupIds = new Set(rootGroupIds); rootGroupIds.forEach((id) => descendantGroupIds(id).forEach((childId) => groupIds.add(childId)));
  const groups = state.board.groups.filter((group) => groupIds.has(group.id));
  const nodes = state.board.nodes.filter((node) => selectedIds.has(node.id) || groupIds.has(node.groupId));
  const nodeIds = new Set(nodes.map((node) => node.id));
  const axes = state.board.axes.filter((axis) => selectedIds.has(axis.id));
  const edges = state.board.edges.filter((edge) => nodeIds.has(edge.from) && nodeIds.has(edge.to));
  if (!nodes.length && !groups.length && !axes.length) return null;
  const included = new Set([...nodes, ...groups, ...axes, ...edges].map(item => item.id));
  const order = (state.board.layers || []).flatMap(layer => layer.items.filter(id => included.has(id)));
  return structuredClone({ format: FORMAT, nodes, groups, axes, edges, order });
}

function itemBounds(payload) {
  const axes = payload.axes.map((axis) => ({
    ...axis,
    w: axis.orientation === "x" ? axis.length : 145,
    h: axis.orientation === "y" ? axis.length : 68,
  }));
  return boundsOf([...payload.nodes, ...payload.groups, ...axes]);
}

function writeSystemClipboard(payload, transfer) {
  const text = JSON.stringify(payload);
  if (transfer) transfer.setData("text/plain", text);
  else navigator.clipboard?.writeText?.(text).catch(() => {});
}

export function readPasteEvent(transfer) {
  const images = [...transfer.files].filter((file) => file.type.startsWith("image/"));
  if (!images.length) {
    for (const item of transfer.items) {
      if (item.kind !== "file" || !item.type.startsWith("image/")) continue;
      const file = item.getAsFile();
      if (file) images.push(file);
    }
  }
  const csv = transfer.getData("text/csv"), tsv = transfer.getData("text/tab-separated-values");
  const text = tsv || csv || transfer.getData("text/plain");
  const delimiter = tsv ? "\t" : csv ? "," : null;
  const table = Boolean(delimiter) || /<table\b/i.test(transfer.getData("text/html")) && /[\t\n]/.test(text);
  return { images, text, delimiter, table, uri: transfer.getData("text/uri-list") };
}

async function readSystemClipboard() {
  const system = navigator.clipboard;
  if (system?.read) {
    try {
      const data = { images: [], text: "", uri: "" };
      for (const item of await system.read()) {
        const imageType = item.types.find((type) => type.startsWith("image/"));
        if (imageType) data.images.push(await item.getType(imageType));
        if (item.types.includes("text/plain")) data.text = await (await item.getType("text/plain")).text();
        for (const [type, delimiter] of [["text/csv", ","], ["text/tab-separated-values", "\t"]]) {
          if (item.types.includes(type)) { data.text = await (await item.getType(type)).text(); data.delimiter = delimiter; data.table = true; }
        }
        if (item.types.includes("text/html") && /[\t\n]/.test(data.text)) data.table ||= /<table\b/i.test(await (await item.getType("text/html")).text());
        if (item.types.includes("text/uri-list")) data.uri = await (await item.getType("text/uri-list")).text();
      }
      return data;
    } catch { /* Some browsers only allow plain text reads outside a paste event. */ }
  }
  try {
    if (system?.readText) return { images: [], text: await system.readText(), uri: "" };
  } catch { /* The in-app clipboard remains available when access is denied. */ }
  return null;
}

export function hasClipboard() { return Boolean(clipboard); }

export function copySelection(transfer = null) {
  const payload = selectedPayload();
  if (!payload) return 0;
  clipboard = payload; pasteCount = 0; writeSystemClipboard(payload, transfer);
  return payload.nodes.length + payload.groups.length + payload.axes.length;
}

export function cutSelection(transfer = null) {
  const payload = selectedPayload();
  if (!payload) return 0;
  clipboard = payload; pasteCount = 0; writeSystemClipboard(payload, transfer);
  const nodeIds = new Set(payload.nodes.map((node) => node.id));
  const groupIds = new Set(payload.groups.map((group) => group.id));
  const axisIds = new Set(payload.axes.map((axis) => axis.id));
  snapshot();
  state.board.nodes = state.board.nodes.filter((node) => !nodeIds.has(node.id));
  state.board.groups = state.board.groups.filter((group) => !groupIds.has(group.id));
  state.board.axes = state.board.axes.filter((axis) => !axisIds.has(axis.id));
  for (const node of state.board.nodes) if (axisIds.has(node.axisBinding?.axisId)) detachNodeFromAxis(node);
  state.board.edges = state.board.edges.filter((edge) => !nodeIds.has(edge.from) && !nodeIds.has(edge.to));
  state.selected.clear(); state.selectedEdge = null; commit("cut", false);
  return payload.nodes.length + payload.groups.length + payload.axes.length;
}

export function copyPayloadItems(payload, point, offset = 0) {
  const sourceBounds = itemBounds(payload);
  const delta = point
    ? { x: point.x - sourceBounds.x, y: point.y - sourceBounds.y }
    : { x: offset, y: offset };
  const groupMap = new Map(payload.groups.map((group) => [group.id, uid("group")]));
  const axisMap = new Map(payload.axes.map((axis) => [axis.id, uid("axis")]));
  const nodeMap = new Map(payload.nodes.map((node) => [node.id, uid("node")]));
  const groups = payload.groups.map((group) => ({ ...structuredClone(group), id: groupMap.get(group.id), parentId: groupMap.get(group.parentId) || null, x: group.x + delta.x, y: group.y + delta.y }));
  const nodes = payload.nodes.map((node) => ({
    ...structuredClone(node),
    id: nodeMap.get(node.id),
    groupId: groupMap.get(node.groupId) || null,
    axisBinding: node.axisBinding && axisMap.has(node.axisBinding.axisId) ? { ...node.axisBinding, axisId: axisMap.get(node.axisBinding.axisId) } : null,
    x: node.x + delta.x,
    y: node.y + delta.y,
    createdAt: Date.now(),
  }));
  const axes = payload.axes.map((axis) => ({ ...structuredClone(axis), id: axisMap.get(axis.id), x: axis.x + delta.x, y: axis.y + delta.y }));
  const edgeMap = new Map(payload.edges.map(edge => [edge.id, uid("edge")]));
  const edges = payload.edges
    .filter((edge) => nodeMap.has(edge.from) && nodeMap.has(edge.to))
    .map((edge) => ({ ...structuredClone(edge), id: edgeMap.get(edge.id), from: nodeMap.get(edge.from), to: nodeMap.get(edge.to), waypoints: shiftWaypoints(edge.waypoints, delta.x, delta.y) }));
  const ids = new Map([...groupMap, ...axisMap, ...nodeMap, ...edgeMap]);
  const order = Array.isArray(payload.order) ? payload.order.map(id => ids.get(id)).filter(Boolean) : [];
  return { nodes, groups, axes, edges, order };
}

export function placePayload(payload, point, { offset = 0, template = false } = {}) {
  const { nodes, groups, axes, edges, order } = copyPayloadItems(payload, point, offset);
  const reason = template ? "Insert template" : "paste";
  snapshot(reason);
  state.board.groups.push(...groups); state.board.nodes.push(...nodes);
  state.board.axes.push(...axes); state.board.edges.push(...edges);
  state.board.layers?.find(layer => layer.id === state.board.activeLayerId)?.items.push(...order);
  state.selected.clear(); state.selectedEdge = null;
  if (groups.length) groups.filter(group => !template || !group.parentId).forEach((group) => state.selected.add(group.id));
  const groupedNodeIds = new Set(nodes.filter((node) => node.groupId).map((node) => node.id));
  nodes.filter((node) => !groupedNodeIds.has(node.id)).forEach((node) => state.selected.add(node.id));
  axes.forEach((axis) => state.selected.add(axis.id));
  commit(reason, false);
  return nodes.length + groups.length + axes.length;
}

function pastePayload(payload, point) {
  return placePayload(payload, point, { offset: 28 * ++pasteCount });
}

export async function pasteSelection(point = null, data = null, externalPoint = point) {
  const board = state.board;
  data ??= await readSystemClipboard();
  if (board !== state.board) return 0;
  if (!data) return clipboard ? pastePayload(clipboard, point) : 0;

  const place = externalPoint || { x: 0, y: 0 };
  if (data.table || (data.text.includes("\t") && !data.uri && !data.text.trimStart().startsWith("{"))) {
    return showTableImport(data.text, data.delimiter || "\t", place, "Imported timeline", board);
  }
  if (data.images.length) return importFiles(data.images, place, { announce: false });
  const text = data.text;
  if (text.trimStart().startsWith("{")) {
    let parsed;
    try { parsed = JSON.parse(text); } catch { /* Ordinary text can start with a brace. */ }
    if (parsed?.format === FORMAT && ["groups", "axes", "nodes", "edges"].every((key) => Array.isArray(parsed[key]))) {
      clipboard = parsed;
      return pastePayload(parsed, point);
    }
  }
  const uri = data.uri.split(/\r?\n/).find((line) => line.trim() && !line.startsWith("#")) || "";
  const textUrl = webUrl(text);
  const url = webUrl(uri) || textUrl;
  if (!url && !text.trim()) return 0;
  let title = text.trim().split(/\r?\n/, 1)[0];
  if (url && (!title || textUrl)) title = url.hostname;
  const node = addNode({ type: url ? "link" : "text", title: title.slice(0, 80), content: url?.href ?? text, ...place, w: 300, h: 180 });
  state.selected = new Set([node.id]);
  state.selectedEdge = null;
  return 1;
}

export function duplicateSelection() {
  const payload = selectedPayload();
  if (!payload) return 0;
  pasteCount = 0;
  return pastePayload(payload, null);
}
