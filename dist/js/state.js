import { defaultLayer, syncLayerItems } from "./layer-order.js";
import { validIcon } from "./board-icons.js";
import { validWaypoints } from "./waypoint-data.js";
import { assetDb, boardDb, historyDb, saveBoardWithAssets } from "./database.js";
import { initializeTimeline, reflowTimelines } from "./timeline.js";
import { initialRuler, normalizeRuler } from "./ruler-scale.js";
import { frameAppearance, paletteFor, pathTypes, nodeStyles } from "./appearance.js";
import { uid } from "./utils.js";

const listeners = new Set();
const history = [];
const future = [];
let saveListener = () => {};
const pendingSaves = new Map();
const savedContents = new WeakMap();
const historyTimers = new Map();
const CURRENT_BOARD_KEY = "infinite-whiteboard-current-board";
const defaultSettings = { palette: "studio", nodeStyle: "classic", connectionType: "curved", snapEnabled: true, gridSnap: false, gridSize: 22, axisSnap: true, snapDistance: 8 };
const legacyPalette = new Map([
  ["#d8ff64", "#ff715b"],
  ["#75d7ff", "#cbd2d0"],
  ["#ff9f68", "#ff715b"],
  ["#d99cff", "#8b2635"],
  ["#68e1b4", "#cbd2d0"],
  ["#ff7f9e", "#8b2635"],
]);

export const state = {
  board: null,
  tool: "select",
  selected: new Set(),
  selectedEdge: null,
};

export function emptyBoard(id = uid("board"), title = "Untitled board") {
  return {
    id,
    title,
    version: 3,
    createdAt: Date.now(),
    updatedAt: Date.now(),
    viewport: { x: innerWidth / 2, y: innerHeight / 2, zoom: 1 },
    nodes: [], edges: [], groups: [], axes: [], bookmarks: [],
    layers: [defaultLayer()], activeLayerId: "layer_default",
    settings: { ...defaultSettings, ruler: normalizeRuler({ visible: false }) },
  };
}

export function normalizeBoard(board) {
  const normalized = board && typeof board === "object" ? board : emptyBoard();
  normalized.id ||= uid("board");
  normalized.title = String(normalized.title || "Untitled board");
  const migrateColors = (normalized.version ?? 1) < 3;
  normalized.version = 3;
  normalized.createdAt ||= normalized.updatedAt || Date.now();
  normalized.updatedAt ||= Date.now();
  normalized.viewport = { x: innerWidth / 2, y: innerHeight / 2, zoom: 1, ...(normalized.viewport || {}) };
  ["nodes", "edges", "groups", "axes", "bookmarks"].forEach((key) => { if (!Array.isArray(normalized[key])) normalized[key] = []; });
  normalized.archivedAt ||= null;
  normalized.settings = { ...defaultSettings, ...normalized.settings };
  normalized.settings.palette = paletteFor(normalized.settings).id;
  if (!nodeStyles.some(([id]) => id === normalized.settings.nodeStyle)) normalized.settings.nodeStyle = "classic";
  if (!pathTypes.some(([id]) => id === normalized.settings.connectionType)) normalized.settings.connectionType = "curved";
  normalized.nodes.forEach((node) => {
    node.icon = validIcon(node.icon);
    if (!Number.isFinite(node.rotation)) node.rotation = 0;
    node.color = (migrateColors && legacyPalette.get(node.color?.toLowerCase())) || node.color || paletteFor(normalized.settings).colors[0];
    if (!nodeStyles.some(([id]) => id === node.nodeStyle)) node.nodeStyle = "inherit";
    node.tags = Array.isArray(node.tags) ? node.tags : [];
    node.groupId ||= null; node.locked = Boolean(node.locked); node.hidden = Boolean(node.hidden);
    if (node.axisBinding && typeof node.axisBinding !== "object") node.axisBinding = null;
  });
  normalized.groups.forEach((group) => {
    group.icon = validIcon(group.icon);
    group.frameStyle = frameAppearance(group).id;
    if (!Number.isFinite(group.rotation)) group.rotation = 0;
    if (!Number.isFinite(group.padding) || group.padding < 0) group.padding = 34;
    group.parentId ||= null; group.locked = Boolean(group.locked); group.hidden = Boolean(group.hidden);
    group.collapsed = Boolean(group.collapsed); group.manualSize = Boolean(group.manualSize);
  });
  normalized.axes.forEach((axis) => {
    axis.mode = ["number", "date", "ruler"].includes(axis.mode) ? axis.mode : "eras";
    axis.eras = Array.isArray(axis.eras) ? axis.eras : [];
    if (axis.mode === "date") initializeTimeline(axis);
    axis.min = Number.isFinite(Number(axis.min)) ? Number(axis.min) : 0;
    axis.max = Number.isFinite(Number(axis.max)) ? Number(axis.max) : 100;
    if (axis.max <= axis.min) axis.max = axis.min + 100;
    axis.step = Math.max(0.0001, Number(axis.step) || 25);
    axis.locked = Boolean(axis.locked); axis.hidden = Boolean(axis.hidden);
  });
  normalized.settings.ruler = normalized.settings.ruler ? normalizeRuler(normalized.settings.ruler) : initialRuler(normalized.axes, normalized.createdAt);
  syncRulerOrientation(normalized);
  [...normalized.groups, ...normalized.axes].forEach((item) => {
    item.color = (migrateColors && legacyPalette.get(item.color?.toLowerCase())) || item.color;
    item.tags = Array.isArray(item.tags) ? item.tags : [];
  });
  normalized.edges.forEach((edge) => {
    edge.waypoints = validWaypoints(edge.waypoints);
    edge.tags = Array.isArray(edge.tags) ? edge.tags : [];
    for (const end of ["from", "to"]) {
      const key = end + "Offset";
      if (Number.isFinite(edge[key])) edge[key] = Math.min(1, Math.max(0, edge[key]));
      else delete edge[key];
    }
    edge.color ||= "#cbd2d0"; edge.style ||= "solid"; edge.direction ||= "forward";
    if (!pathTypes.some(([id]) => id === edge.connectionType)) edge.connectionType = "inherit";
    edge.locked = Boolean(edge.locked); edge.hidden = Boolean(edge.hidden);
  });
  syncLayerItems(normalized);
  reflowTimelines(normalized);
  return normalized;
}

async function hydrateHistory(boardId) {
  const record = await historyDb.get(boardId).catch(() => null);
  history.length = 0; future.length = 0;
  if (!record) return;
  history.push(...(record.past || []).map(normalizeHistoryEntry).filter(Boolean));
  future.push(...(record.future || []).map(normalizeHistoryEntry).filter(Boolean));
}

function normalizeHistoryEntry(entry) {
  const board = entry?.board || entry;
  if (!board?.id) return null;
  return { id: entry.id || uid("version"), at: entry.at || board.updatedAt || Date.now(), reason: entry.reason || "Change", label: entry.label || "", board, selection: entry.selection };
}

export async function loadBoard(id = localStorage.getItem(CURRENT_BOARD_KEY), { createIfMissing = true } = {}) {
  let board = id ? await boardDb.get(id) : null;
  if (!board) {
    const boards = await boardDb.all();
    board = boards.find((item) => !item.archivedAt) || boards[0];
    if (!board && !createIfMissing) return null;
    board ||= await createInitialBoard();
  }
  state.board = normalizeBoard(board);
  localStorage.setItem(CURRENT_BOARD_KEY, state.board.id);
  state.selected.clear(); state.selectedEdge = null;
  await hydrateHistory(state.board.id);
  return state.board;
}

async function createInitialBoard() {
  const board = emptyBoard("default");
  await boardDb.put(board);
  return board;
}

// Bounds, clipboard and arrangement tools consume the orientation on each axis.
function syncRulerOrientation(board) {
  for (const axis of board.axes) {
    if (axis.mode === "ruler") axis.orientation = board.settings.ruler.orientation;
  }
}

function scheduleSave(board, cameraOnly = false) {
  // Reuse the last committed content so a pan cannot save a half-finished gesture.
  const previous = cameraOnly && savedContents.get(board);
  const copy = previous ? { ...previous, viewport: { ...board.viewport } } : structuredClone(board);
  copy.updatedAt = Date.now();
  board.updatedAt = copy.updatedAt;
  savedContents.set(board, copy);
  const current = pendingSaves.get(copy.id); if (current) clearTimeout(current.timer);
  const timer = setTimeout(() => writeBoard(copy.id), 450);
  pendingSaves.set(copy.id, { timer, board: copy });
}

async function writeBoard(id) {
  const pending = pendingSaves.get(id); if (!pending) return;
  pendingSaves.delete(id);
  try {
    await boardDb.put(pending.board);
    if (state.board?.id === id) saveListener("saved");
  } catch (error) {
    if (state.board?.id === id) saveListener("error", error);
  }
}

export async function flushBoardSave(id = state.board?.id) {
  const pending = pendingSaves.get(id);
  if (!pending) return;
  clearTimeout(pending.timer);
  await writeBoard(id);
}

function persistHistory(boardId = state.board?.id) {
  if (!boardId) return;
  clearTimeout(historyTimers.get(boardId));
  const record = { id: boardId, past: history.slice(), future: future.slice(), updatedAt: Date.now() };
  historyTimers.set(boardId, setTimeout(async () => {
    historyTimers.delete(boardId);
    try { await historyDb.put(record); }
    catch (error) { if (state.board?.id === boardId) saveListener("error", error); }
  }, 250));
}

export function onSaveStatus(listener) { saveListener = listener; }
export function subscribe(listener) { listeners.add(listener); return () => listeners.delete(listener); }
export function notify(reason = "update") { listeners.forEach((listener) => listener(reason)); }
export function canUndo() { return history.length > 0; }
export function canRedo() { return future.length > 0; }
function selectionSnapshot() {
  return { ids: [...state.selected], edge: state.selectedEdge };
}
function restoreSelection(saved) {
  if (saved) { state.selected = new Set(saved.ids); state.selectedEdge = saved.edge; }
  const ids = new Set([...state.board.nodes, ...state.board.groups, ...state.board.axes].map(i => i.id));
  for (const id of state.selected) if (!ids.has(id)) state.selected.delete(id);
  if (state.selectedEdge && !state.board.edges.some(e => e.id === state.selectedEdge)) state.selectedEdge = null;
}

export function snapshot(reason = "Change", label = "", { selection = false } = {}) {
  history.push({ id: uid("version"), at: Date.now(), reason, label, selection: selection ? selectionSnapshot() : undefined, board: structuredClone(state.board) });
  if (history.length > 80) history.shift();
  future.length = 0;
  persistHistory();
}
export function commit(reason = "update", record = true) {
  if (reason !== "viewport") {
    if (record) snapshot(reason);
    else if (history.at(-1)?.reason === "Change") {
      history[history.length - 1] = { ...history.at(-1), reason };
      persistHistory();
    }
    syncLayerItems(state.board);
    syncRulerOrientation(state.board);
    reflowTimelines(state.board);
  }
  saveListener("saving");
  scheduleSave(state.board, reason === "viewport");
  notify(reason);
}
export function undo() {
  const previous = history.pop();
  if (!previous) return false;
  future.push({ id: uid("version"), at: Date.now(), reason: "Redo point", selection: previous.selection && selectionSnapshot(), board: structuredClone(state.board) });
  state.board = normalizeBoard(structuredClone(previous.board)); restoreSelection(previous.selection);
  saveListener("saving"); scheduleSave(state.board); persistHistory(); notify("history"); return true;
}
export function redo() {
  const next = future.pop();
  if (!next) return false;
  history.push({ id: uid("version"), at: Date.now(), reason: "Undo point", selection: next.selection && selectionSnapshot(), board: structuredClone(state.board) });
  state.board = normalizeBoard(structuredClone(next.board)); restoreSelection(next.selection);
  saveListener("saving"); scheduleSave(state.board); persistHistory(); notify("history"); return true;
}

export function historyEntries() {
  return history.map(({ id, at, reason, label }) => ({ id, at, reason, label })).reverse();
}

export function createCheckpoint(label = "Manual checkpoint") {
  snapshot("Checkpoint", label.trim() || "Manual checkpoint");
  return history.at(-1).id;
}

export function restoreHistoryEntry(id) {
  const entry = history.find((item) => item.id === id);
  if (!entry) return false;
  snapshot("Before history restore");
  state.board = normalizeBoard(structuredClone(entry.board));
  commit("history-restore", false); notify("history"); return true;
}

export async function listBoards({ includeArchived = true, summariesOnly = false } = {}) {
  const boards = (await boardDb.all()).filter(board => includeArchived || !board.archivedAt);
  const entries = summariesOnly
    ? boards.map(({ id, title, updatedAt }) => ({ id, title, updatedAt }))
    : boards.map(normalizeBoard);
  return entries.sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
}

export async function openBoard(id) {
  if (state.board?.id === id) return state.board;
  await flushBoardSave();
  const board = await boardDb.get(id);
  if (!board) throw new Error("That board could not be found.");
  state.board = normalizeBoard(board); state.selected.clear(); state.selectedEdge = null;
  localStorage.setItem(CURRENT_BOARD_KEY, id); await hydrateHistory(id); notify("board"); return state.board;
}

export async function createBoard(title = "Untitled board", source = null, assets = []) {
  await flushBoardSave();
  const board = normalizeBoard(source ? structuredClone(source) : emptyBoard());
  board.id = uid("board"); board.title = title.trim() || source?.title || "Untitled board";
  board.createdAt = Date.now(); board.updatedAt = Date.now(); board.archivedAt = null;
  if (assets.length) await saveBoardWithAssets(board, assets);
  else await boardDb.put(board);
  await historyDb.delete(board.id).catch(() => {});
  return openBoard(board.id);
}

export async function duplicateBoard(id) {
  const source = await boardDb.get(id);
  if (!source) throw new Error("That board could not be found.");
  return createBoard(`${source.title} copy`, source);
}

export async function archiveBoard(id, archived = true) {
  await flushBoardSave(id);
  const board = await boardDb.get(id); if (!board) return false;
  board.archivedAt = archived ? Date.now() : null; board.updatedAt = Date.now(); await boardDb.put(board);
  if (state.board?.id === id) state.board.archivedAt = board.archivedAt;
  notify("boards"); return true;
}

export async function deleteBoard(id) {
  await flushBoardSave();
  const boards = await listBoards();
  if (boards.length <= 1) throw new Error("At least one board must remain.");
  await flushBoardSave(id); clearTimeout(historyTimers.get(id)); historyTimers.delete(id); await boardDb.delete(id); await historyDb.delete(id);
  const remaining = boards.filter((board) => board.id !== id);
  const referencedAssets = new Set(remaining.flatMap((board) => board.nodes.filter((node) => node.assetId).map((node) => node.assetId)));
  const assets = await assetDb.all(); await Promise.all(assets.filter((asset) => !referencedAssets.has(asset.id)).map((asset) => assetDb.delete(asset.id)));
  if (state.board?.id === id) await openBoard((remaining.find((board) => !board.archivedAt) || remaining[0]).id);
  notify("boards"); return true;
}

export async function replaceCurrentBoard(board) {
  snapshot("Before backup restore");
  const id = state.board.id; const createdAt = state.board.createdAt;
  state.board = normalizeBoard(structuredClone(board)); state.board.id = id; state.board.createdAt = createdAt;
  state.board.updatedAt = Date.now(); state.selected.clear(); state.selectedEdge = null;
  commit("restore", false); await flushBoardSave(id); notify("board"); return state.board;
}
export function newNode(partial) {
  return {
    id: uid("node"), type: "text", title: "Untitled", description: "", content: "",
    x: 0, y: 0, w: 260, h: 160, category: "", tags: [], groupId: null,
    icon: "", nodeStyle: "inherit", color: paletteFor(state.board?.settings).colors[0], rotation: 0, locked: false, hidden: false, axisBinding: null, createdAt: Date.now(), ...partial,
  };
}
export function addNode(partial) {
  const node = newNode(partial);
  snapshot(); state.board.nodes.push(node); commit("nodes", false); return node;
}
export function getNode(id) { return state.board.nodes.find((node) => node.id === id); }
export function removeSelected() {
  const requested = new Set(state.selected);
  const ids = new Set([...requested].filter((id) => {
    const item = [...state.board.nodes, ...state.board.groups, ...state.board.axes].find((entry) => entry.id === id);
    return item && !item.locked;
  }));
  const selectedEdge = state.board.edges.find((edge) => edge.id === state.selectedEdge && !edge.locked)?.id || null;
  if (!ids.size && !selectedEdge) return false;
  snapshot();
  const groupParents = new Map(state.board.groups.map((group) => [group.id, group.parentId || null]));
  const survivingParent = (id) => { let parentId = id; const seen = new Set(); while (parentId && ids.has(parentId) && !seen.has(parentId)) { seen.add(parentId); parentId = groupParents.get(parentId) || null; } return parentId; };
  state.board.nodes = state.board.nodes.filter((node) => !ids.has(node.id));
  state.board.groups = state.board.groups.filter((group) => !ids.has(group.id));
  state.board.axes = state.board.axes.filter((axis) => !ids.has(axis.id));
  state.board.nodes.forEach((node) => { if (ids.has(node.groupId)) node.groupId = survivingParent(node.groupId); if (ids.has(node.axisBinding?.axisId)) node.axisBinding = null; });
  state.board.groups.forEach((group) => { if (ids.has(group.parentId)) group.parentId = survivingParent(group.parentId); });
  state.board.edges = state.board.edges.filter((edge) => !ids.has(edge.from) && !ids.has(edge.to) && edge.id !== selectedEdge);
  state.selected.clear(); state.selectedEdge = null; commit("delete", false); return true;
}
