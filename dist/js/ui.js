import { $, escapeHtml } from "./utils.js";

const modalRoot = () => $("#modal-root");
const toastRoot = () => $("#toast-root");

export function toast(title, message = "", type = "success", duration = 3400) {
  const element = document.createElement("div");
  element.className = `toast ${type}`;
  element.innerHTML = `<div><strong>${escapeHtml(title)}</strong>${message ? `<span>${escapeHtml(message)}</span>` : ""}</div>`;
  toastRoot().append(element);
  setTimeout(() => element.remove(), duration);
}

export function openModal({ title, content, actions = [], onClose }) {
  const opener = document.activeElement;
  const backdrop = document.createElement("div");
  backdrop.className = "modal-backdrop";
  const actionHtml = actions.map((action, index) => `<button class="button ${action.className || ""}" data-action="${index}">${escapeHtml(action.label)}</button>`).join("");
  backdrop.innerHTML = `<section class="modal" role="dialog" aria-modal="true" aria-label="${escapeHtml(title)}"><header class="modal-head"><h2>${escapeHtml(title)}</h2><button class="modal-close" aria-label="Close">×</button></header><div class="modal-body"></div>${actions.length ? `<footer class="modal-actions">${actionHtml}</footer>` : ""}</section>`;
  const body = $(".modal-body", backdrop);
  if (typeof content === "string") body.innerHTML = content;
  else body.append(content);
  const close = (value) => {
    backdrop.remove();
    document.removeEventListener("keydown", onKey);
    if (document.activeElement === document.body && opener?.isConnected) opener.focus({ preventScroll: true });
    onClose?.(value);
  };
  const onKey = (event) => event.key === "Escape" && backdrop === modalRoot().lastElementChild && close(null);
  $(".modal-close", backdrop).onclick = () => close(null);
  backdrop.onclick = (event) => { if (event.target === backdrop) close(null); };
  actions.forEach((action, index) => {
    $(`[data-action="${index}"]`, backdrop).onclick = async () => {
      const result = await action.onClick?.(body, close);
      if (action.close !== false) close(result);
    };
  });
  document.addEventListener("keydown", onKey);
  modalRoot().append(backdrop);
  setTimeout(() => $("input,textarea,select,button", body)?.focus(), 0);
  return { element: backdrop, body, close };
}

export function confirmDialog({ title = "Are you sure?", message, confirmLabel = "Confirm", destructive = false }) {
  return new Promise((resolve) => openModal({
    title,
    content: `<p class="modal-copy">${escapeHtml(message)}</p>`,
    onClose: (value) => resolve(Boolean(value)),
    actions: [
      { label: "Cancel", onClick: () => false },
      { label: confirmLabel, className: destructive ? "danger" : "primary", onClick: () => true },
    ],
  }));
}

export function promptDialog({ title, label, value = "", multiline = false, placeholder = "", confirmLabel = "Save" }) {
  return new Promise((resolve) => {
    const field = document.createElement("div");
    field.className = "field";
    const control = multiline ? "textarea" : "input";
    field.innerHTML = `<label>${escapeHtml(label)}</label><${control} placeholder="${escapeHtml(placeholder)}">${multiline ? escapeHtml(value) : ""}</${control}>`;
    const input = $(control, field);
    input.setAttribute("aria-label", label);
    if (!multiline) input.value = value;
    openModal({
      title,
      content: field,
      onClose: (result) => resolve(result === null ? null : String(result)),
      actions: [
        { label: "Cancel", onClick: () => null },
        { label: confirmLabel, className: "primary", onClick: () => input.value.trim() },
      ],
    });
  });
}

export function alertDialog({ title = "Notice", message }) {
  return new Promise((resolve) => openModal({
    title,
    content: `<p class="modal-copy">${escapeHtml(message)}</p>`,
    onClose: resolve,
    actions: [{ label: "OK", className: "primary", onClick: () => true }],
  }));
}

let activeContextMenu = null;

export function closeContextMenu() {
  activeContextMenu?.abort();
  activeContextMenu = null;
}

export function openContextMenu({ x, y, label = "Selection actions", items = [] }) {
  closeContextMenu();
  const menu = document.createElement("div");
  menu.className = "context-menu";
  menu.setAttribute("role", "menu");
  menu.setAttribute("aria-label", label);
  // A long press can open a menu under a finger before its release generates a click.
  let pressed = null;
  menu.addEventListener("pointerdown", event => { pressed = event.target.closest("button"); });
  items.forEach((item) => {
    if (item.separator) {
      const separator = document.createElement("div"); separator.className = "context-separator"; separator.setAttribute("role", "separator"); menu.append(separator); return;
    }
    const button = document.createElement("button");
    button.type = "button"; button.className = item.destructive ? "destructive" : ""; button.setAttribute("role", "menuitem");
    button.disabled = item.disabled; button.innerHTML = `<span>${escapeHtml(item.label)}</span>${item.shortcut ? `<kbd>${escapeHtml(item.shortcut)}</kbd>` : ""}`;
    button.addEventListener("click", async event => {
      if (event.detail && pressed !== button) return;
      closeContextMenu(); await item.action?.();
    });
    menu.append(button);
  });
  document.body.append(menu);
  activeContextMenu = new AbortController();
  activeContextMenu.signal.addEventListener("abort", () => menu.remove(), { once: true });
  const rect = menu.getBoundingClientRect();
  menu.style.left = `${Math.max(6, Math.min(x, innerWidth - rect.width - 6))}px`;
  menu.style.top = `${Math.max(6, Math.min(y, innerHeight - rect.height - 6))}px`;
  const closeOnPointer = (event) => { if (!menu.contains(event.target)) closeContextMenu(); };
  const closeOnKey = (event) => {
    if (event.key === "Escape") { event.stopPropagation(); closeContextMenu(); return; }
    if (!["ArrowDown", "ArrowUp"].includes(event.key)) return;
    event.preventDefault(); event.stopPropagation();
    const buttons = [...menu.querySelectorAll("button:not(:disabled)")];
    const current = buttons.indexOf(document.activeElement);
    const offset = event.key === "ArrowDown" ? 1 : -1;
    buttons[(current + offset + buttons.length) % buttons.length]?.focus();
  };
  document.addEventListener("pointerdown", closeOnPointer, { capture: true, signal: activeContextMenu.signal });
  menu.addEventListener("keydown", closeOnKey);
  menu.querySelector("button:not(:disabled)")?.focus({ preventScroll: true });
  return menu;
}
