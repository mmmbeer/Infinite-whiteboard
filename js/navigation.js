import { commit, snapshot, state } from "./state.js";
import { selectionBounds } from "./arrange.js";
import { rulerValueLabel } from "./ruler-scale.js";
import { openModal, promptDialog, toast } from "./ui.js";
import { $, escapeHtml, uid } from "./utils.js";

function saveBookmark(name, location) {
  const bookmark = { id: uid("bookmark"), name, ...location };
  snapshot("Save bookmark");
  state.board.bookmarks.push(bookmark);
  commit("bookmarks", false);
  return bookmark;
}

export function addBookmark(name, canvas, useSelection = false) {
  const bounds = useSelection ? selectionBounds() : null;
  return saveBookmark(name.trim() || `View ${state.board.bookmarks.length + 1}`, {
    viewport: structuredClone(state.board.viewport), bounds,
  });
}

export async function bookmarkRulerHere(position) {
  const board = state.board;
  const label = rulerValueLabel(board.settings.ruler, position, board.viewport.zoom);
  const name = await promptDialog({ title: "Bookmark timeline location", label: "Bookmark name", value: label });
  if (name === null || state.board !== board) return;
  saveBookmark(name || label, { rulerPosition: position });
  toast("Bookmark saved", name || label);
}

export function goToBookmark(bookmark, canvas) {
  if (!bookmark) return false;
  if (Number.isFinite(bookmark.rulerPosition)) {
    const center = canvas.viewportCenter();
    center[state.board.settings.ruler.orientation] = bookmark.rulerPosition;
    canvas.centerOnWorld(center);
    commit("viewport", false);
  } else if (bookmark.bounds) canvas.zoomToBounds(bookmark.bounds);
  else { state.board.viewport = structuredClone(bookmark.viewport); canvas.applyTransform(); commit("viewport", false); }
  return true;
}

function bookmarkDetail(bookmark) {
  if (Number.isFinite(bookmark.rulerPosition)) {
    const { settings, viewport } = state.board;
    return `Timeline · ${rulerValueLabel(settings.ruler, bookmark.rulerPosition, viewport.zoom)}`;
  }
  return bookmark.bounds ? "Selection area" : `${Math.round(bookmark.viewport.zoom * 100)}% view`;
}

export function showBookmarks(canvas) {
  const content = document.createElement("div"); content.className = "bookmark-browser";
  const modal = openModal({ title: "Navigation bookmarks", content });
  const render = () => {
    content.innerHTML = `<div class="bookmark-create"><input data-bookmark-name placeholder="Bookmark name" /><button class="button primary" data-save-view>Save view</button><button class="button" data-save-selection ${state.selected.size ? "" : "disabled"}>Save selection</button></div><div class="bookmark-list">${state.board.bookmarks.length ? state.board.bookmarks.map((bookmark) => `<article class="bookmark-row"><button data-open-bookmark="${escapeHtml(bookmark.id)}"><strong>${escapeHtml(bookmark.name)}</strong><span>${escapeHtml(bookmarkDetail(bookmark))}</span></button><button class="button ghost danger" data-delete-bookmark="${escapeHtml(bookmark.id)}" aria-label="Delete bookmark">×</button></article>`).join("") : `<div class="empty-list">No bookmarks yet.</div>`}</div>`;
  };
  content.addEventListener("click", (event) => {
    const input = $("[data-bookmark-name]", content);
    if (event.target.closest("[data-save-view]")) { addBookmark(input.value, canvas, false); render(); toast("Bookmark saved"); return; }
    if (event.target.closest("[data-save-selection]")) { addBookmark(input.value, canvas, true); render(); toast("Selection bookmark saved"); return; }
    const openId = event.target.closest("[data-open-bookmark]")?.dataset.openBookmark;
    if (openId) { goToBookmark(state.board.bookmarks.find((item) => item.id === openId), canvas); modal.close(); canvas.refreshSelection(); return; }
    const deleteId = event.target.closest("[data-delete-bookmark]")?.dataset.deleteBookmark;
    if (deleteId) { snapshot(); state.board.bookmarks = state.board.bookmarks.filter((item) => item.id !== deleteId); commit("bookmarks", false); render(); }
  });
  render();
}
