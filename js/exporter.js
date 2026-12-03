import { syncLayerItems } from "./layer-order.js";
import { assetDb } from "./database.js";
import { state } from "./state.js";
import { boardBounds, renderRegion } from "./screenshot.js";
import { makeZip } from "./zip.js";
import { downloadBlob, safeName } from "./utils.js";
import { openModal, toast } from "./ui.js";
import { isEffectivelyHidden } from "./item-tree.js";

function uniqueAssetName(asset, used) {
  const safe = asset.name.replace(/[^a-z0-9._-]+/gi, "-") || `${asset.id}.bin`;
  let name = safe; let index = 2;
  while (used.has(name)) { const dot = safe.lastIndexOf("."); name = dot > 0 ? `${safe.slice(0, dot)}-${index}${safe.slice(dot)}` : `${safe}-${index}`; index += 1; }
  used.add(name); return name;
}

function snapshotForExport(visibleOnly) {
  const source = state.board;
  if (!visibleOnly) return structuredClone(source);
  const visible = (item) => !isEffectivelyHidden(item);
  const board = structuredClone({ ...source, nodes: source.nodes.filter(visible), groups: source.groups.filter(visible), axes: source.axes.filter(visible), edges: [] });
  const nodeIds = new Set(board.nodes.map((node) => node.id));
  const axisIds = new Set(board.axes.map((axis) => axis.id));
  board.edges = structuredClone(source.edges.filter((edge) => !edge.hidden && nodeIds.has(edge.from) && nodeIds.has(edge.to)));
  for (const node of board.nodes) {
    if (node.axisBinding && !axisIds.has(node.axisBinding.axisId)) node.axisBinding = null;
  }
  syncLayerItems(board);
  return board;
}

export async function createBoardArchive(visibleOnly, preview) {
  const board = snapshotForExport(visibleOnly);
  const ids = [...new Set(board.nodes.map((node) => node.assetId).filter(Boolean))];
  const used = new Set();
  const assets = await Promise.all(ids.map((id) => assetDb.get(id)));
  const entries = [];
  board.exportedAt = new Date().toISOString();
  board.assetManifest = [];
  for (const [index, id] of ids.entries()) {
    const asset = assets[index];
    if (!asset?.blob) throw new Error(`Missing original asset: ${board.nodes.find((node) => node.assetId === id).title || id}.`);
    const name = uniqueAssetName(asset, used);
    board.assetManifest.push({ id, name, originalName: asset.name, type: asset.type, size: asset.blob.size });
    entries.push({ name: `assets/${name}`, data: asset.blob });
  }
  entries.push({ name: "board.json", data: JSON.stringify(board, null, 2) });
  const image = await preview;
  if (image) entries.push({ name: "preview.png", data: image });
  const scope = visibleOnly ? "Only items visible on the canvas are included." : "All board items and their original assets are included, including hidden items and collapsed frames.";
  entries.push({ name: "README.txt", data: `Infinite Whiteboard ZIP\n\n${scope}\nRestore this ZIP from the Boards menu.\n` });
  return makeZip(entries);
}

async function exportBoard(visibleOnly) {
  const title = safeName(state.board.title);
  try {
    const bounds = boardBounds();
    const scale = Math.min(1, 2048 / Math.max(bounds.w, bounds.h, 1));
    const preview = renderRegion(bounds, { scale }).catch(() => null);
    const zip = await createBoardArchive(visibleOnly, preview);
    downloadBlob(zip, `${title}-${visibleOnly ? "visible" : "backup"}.zip`);
    toast(visibleOnly ? "Visible content exported" : "Board backed up");
  } catch (error) { toast("Export failed", error.message, "error"); }
}

export function showExportOptions() {
  const content = document.createElement("div");
  content.className = "create-menu";
  const modal = openModal({ title: "Export ZIP", content });
  for (const [label, description, visibleOnly] of [
    ["Back up board", "All items, connections, and original assets, including hidden content.", false],
    ["Export visible content", "Only visible items and their assets. Hidden items and contents of collapsed frames are omitted.", true],
  ]) {
    const button = document.createElement("button");
    button.className = "create-choice";
    button.innerHTML = `<strong>${label}</strong><span>${description}</span>`;
    button.onclick = () => { modal.close(); exportBoard(visibleOnly); };
    content.append(button);
  }
}
