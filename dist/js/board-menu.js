import { listBoards, state } from "./state.js";
import { toast } from "./ui.js";
import { $ } from "./utils.js";

export function bindBoardMenu(actions) {
  const root = $(".board-menu"), toggle = $("#boards-btn"), menu = $("#board-commands");
  const local = $("#local-boards-btn"), submenu = $("#local-boards-menu"), recent = $(".recent-boards", submenu);
  const items = panel => [...panel.querySelectorAll('[role="menuitem"]')].filter(el => el.closest('[role="menu"]') === panel);
  let request = 0, leaveTimer, boardList;
  let enterWhenLoaded = false;

  function closeLocal() {
    clearTimeout(leaveTimer);
    ++request;
    enterWhenLoaded = false;
    submenu.hidden = true;
    local.setAttribute("aria-expanded", "false");
  }

  function close(restoreFocus = false) {
    closeLocal();
    boardList = null;
    menu.hidden = true;
    toggle.setAttribute("aria-expanded", "false");
    if (restoreFocus) toggle.focus({ preventScroll: true });
  }

  function open(last = false) {
    menu.hidden = false;
    toggle.setAttribute("aria-expanded", "true");
    items(menu).at(last ? -1 : 0).focus();
  }

  async function openLocal(focus = false) {
    clearTimeout(leaveTimer);
    if (focus) enterWhenLoaded = true;
    if (!submenu.hidden) {
      if (focus && recent.hasAttribute("aria-busy")) local.focus();
      else if (focus) items(submenu)[0]?.focus();
      return;
    }
    const current = ++request;
    submenu.hidden = false;
    local.setAttribute("aria-expanded", "true");
    recent.textContent = "Loading boards…";
    recent.setAttribute("aria-busy", "true");
    if (focus) local.focus();
    try {
      boardList ??= listBoards({ includeArchived: false, summariesOnly: true });
      const boards = await boardList;
      if (current !== request) return;
      recent.replaceChildren();
      for (const board of boards) {
        const button = document.createElement("button");
        button.type = "button";
        button.setAttribute("role", "menuitem");
        button.dataset.boardId = board.id;
        const active = board.id === state.board.id;
        if (active) button.setAttribute("aria-current", "true");
        button.textContent = (active ? state.board.title : board.title) || "Untitled board";
        button.title = button.textContent;
        recent.append(button);
      }
      if (!boards.length) recent.textContent = "No local boards";
    } catch {
      if (current !== request) return;
      boardList = null;
      recent.textContent = "Could not load local boards.";
    } finally {
      if (current === request) {
        recent.removeAttribute("aria-busy");
        if (enterWhenLoaded && document.activeElement === local) items(submenu)[0]?.focus();
      }
    }
  }

  toggle.addEventListener("click", () => menu.hidden ? open() : close(true));
  menu.addEventListener("click", async event => {
    const button = event.target.closest('[role="menuitem"]');
    if (!button) return;
    if (button === local) return openLocal(true);
    close(true);
    try {
      if (button.dataset.boardId) await actions.open(button.dataset.boardId);
      else await actions[button.dataset.boardCommand]();
    } catch (error) { toast("Board action failed", error.message, "error"); }
  });
  local.addEventListener("pointerenter", event => { if (event.pointerType === "mouse") openLocal(); });
  submenu.addEventListener("pointerenter", () => clearTimeout(leaveTimer));
  for (const button of items(menu).filter(button => button !== local)) {
    button.addEventListener("pointerenter", event => {
      if (event.pointerType !== "mouse" || submenu.hidden) return;
      clearTimeout(leaveTimer);
      leaveTimer = setTimeout(() => {
        if (submenu.contains(document.activeElement)) button.focus();
        closeLocal();
      }, 180);
    });
  }
  document.addEventListener("pointerdown", event => {
    if (!menu.hidden && !root.contains(event.target)) close();
  }, true);
  root.addEventListener("focusout", event => {
    if (event.relatedTarget && !root.contains(event.relatedTarget)) close();
  });
  root.addEventListener("keydown", event => {
    const key = event.key;
    if (menu.hidden) {
      if (event.target === toggle && ["ArrowDown", "ArrowUp"].includes(key)) {
        event.preventDefault(); event.stopPropagation(); open(key === "ArrowUp");
      }
      return;
    }
    event.stopPropagation();
    if (key === "Tab") { close(true); return; }
    const inLocal = submenu.contains(event.target);
    if (key === "Escape" || key === "ArrowLeft") {
      event.preventDefault();
      if (!submenu.hidden) { closeLocal(); local.focus(); }
      else if (key === "Escape") close(true);
    } else if (key === "ArrowRight" && event.target === local) {
      event.preventDefault(); openLocal(true);
    } else if (["ArrowUp", "ArrowDown", "Home", "End"].includes(key)) {
      event.preventDefault();
      if (!inLocal) closeLocal();
      const options = items(inLocal ? submenu : menu);
      const index = options.indexOf(event.target);
      const next = key === "Home" ? 0 : key === "End" ? options.length-1 :
        (index + (key === "ArrowDown" ? 1 : -1) + options.length) % options.length;
      options[next]?.focus();
    }
  });
}
