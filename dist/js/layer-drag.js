import { moveLayer, moveLayerItem } from "./layer-actions.js";
import { state } from "./state.js";

export function bindLayerDrag(sheet, refresh) {
  const scroller = sheet.querySelector(".layer-sections");

  function dropTarget(x, y, source) {
    const hit = document.elementFromPoint(x, y);
    const section = hit?.closest("[data-layer-id]");
    if (!section || !sheet.contains(section)) return null;
    const layerId = section.dataset.layerId;
    const row = hit.closest("[data-item-id]");
    const element = source.item ? row || section.querySelector(".layer-heading") : section;
    const neighbor = source.item ? row?.dataset.itemId || null : layerId;
    if (source.id === neighbor) return null;
    const bounds = (!source.item && hit.closest(".layer-heading") || element).getBoundingClientRect();
    const above = y < bounds.top + bounds.height / 2;
    return { element, layerId, neighbor, above, indicator: source.item && !row ? "inside" : above ? "above" : "below" };
  }

  sheet.addEventListener("pointerdown", event => {
    const rowLabel = event.pointerType === "mouse" ? event.target.closest("[data-layer-focus], [data-activate]") : null;
    const handle = event.target.closest("[data-grip]") || rowLabel;
    const grip = handle?.closest(".layer-row,.layer-heading")?.querySelector("[data-grip]");
    if (!grip || grip.disabled || event.button !== 0 || !event.isPrimary) return;
    const source = { id: grip.dataset.grip, item: Boolean(handle.closest("[data-item-id]")) };
    const board = state.board;
    let pointer = { x: event.clientX, y: event.clientY }, target, frame, dragging = false;
    const controller = new AbortController();
    const options = { signal: controller.signal };
    const mark = () => {
      if (target) delete target.element.dataset.drop;
      target = dropTarget(pointer.x, pointer.y, source);
      if (target) target.element.dataset.drop = target.indicator;
    };
    const scroll = () => {
      if (!handle.isConnected || state.board !== board) { finish(); return; }
      const bounds = scroller.getBoundingClientRect();
      const { x, y } = pointer;
      if (x >= bounds.left && x <= bounds.right && y >= bounds.top && y <= bounds.bottom) {
        const speed = Math.max(0, 28 - (bounds.bottom - y)) - Math.max(0, 28 - (y - bounds.top));
        if (speed) { scroller.scrollTop += Math.sign(speed) * Math.ceil(Math.abs(speed) / 3); mark(); }
      }
      frame = requestAnimationFrame(scroll);
    };
    function finish() {
      controller.abort(); cancelAnimationFrame(frame);
      if (target) delete target.element.dataset.drop;
      handle.classList.remove("dragging");
      if (handle.hasPointerCapture(event.pointerId)) handle.releasePointerCapture(event.pointerId);
    }
    handle.setPointerCapture(event.pointerId);
    handle.addEventListener("pointermove", move => {
      if (move.pointerId !== event.pointerId) return;
      pointer = { x: move.clientX, y: move.clientY };
      if (!dragging && Math.hypot(pointer.x - event.clientX, pointer.y - event.clientY) < 4) return;
      if (!dragging) { dragging = true; handle.classList.add("dragging"); frame = requestAnimationFrame(scroll); }
      mark();
    }, options);
    handle.addEventListener("pointerup", up => {
      if (up.pointerId !== event.pointerId) return;
      const drop = dragging && dropTarget(up.clientX, up.clientY, source);
      finish();
      if (rowLabel && dragging) {
        const suppressClick = click => { click.preventDefault(); click.stopPropagation(); };
        sheet.addEventListener("click", suppressClick, { capture: true, once: true });
        setTimeout(() => sheet.removeEventListener("click", suppressClick, true), 0);
      }
      if (!drop || board !== state.board) return;
      const changed = source.item ? moveLayerItem(source.id, drop.layerId, drop.neighbor, drop.above)
        : moveLayer(source.id, drop.neighbor, drop.above);
      if (changed) refresh();
    }, options);
    handle.addEventListener("lostpointercapture", finish, options);
    handle.addEventListener("pointercancel", finish, options);
    window.addEventListener("blur", finish, options);
    document.addEventListener("keydown", key => {
      if (key.key === "Escape") { key.preventDefault(); key.stopImmediatePropagation(); finish(); }
    }, { ...options, capture: true });
  });

  sheet.addEventListener("keydown", event => {
    const handle = event.target.closest("[data-grip]");
    if (!handle || !["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight"].includes(event.key)) return;
    event.preventDefault(); event.stopPropagation();
    const layers = state.board.layers;
    const index = layers.findIndex(layer => layer.id === handle.closest("[data-layer-id]").dataset.layerId);
    const layer = layers[index];
    const item = handle.closest("[data-item-id]")?.dataset.itemId;
    const up = event.key === "ArrowUp", sideways = ["ArrowLeft", "ArrowRight"].includes(event.key);
    let changed;
    if (sideways && item) {
      const target = layers[index + (event.key === "ArrowRight" ? 1 : -1)];
      if (target) changed = moveLayerItem(item, target.id);
    } else if (!sideways && item) {
      const neighbor = layer.items[layer.items.indexOf(item) + (up ? 1 : -1)];
      if (neighbor) changed = moveLayerItem(item, layer.id, neighbor, up);
    } else if (!sideways) {
      const neighbor = layers[index + (up ? 1 : -1)];
      if (neighbor) changed = moveLayer(layer.id, neighbor.id, up);
    }
    if (changed) refresh();
  });
}
