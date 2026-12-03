import { state, snapshot, commit } from "./state.js";
import { edgeScene } from "./edge-scene.js";

function update(edge, points, refresh) {
  if (edge.locked || !state.board.edges.includes(edge)) return;
  snapshot("Edit waypoints");
  edge.waypoints = points;
  commit("waypoints", false);
  refresh();
}

export function waypointFields(edge) {
  const rows = (edge.waypoints || []).map((p, i) => `<div class="waypoint-row">
    <span>${i+1}</span>${["x","y"].map(axis => `<label>${axis.toUpperCase()} <input type="number" step="any" data-coordinate="${axis}" data-index="${i}" value="${p[axis]}" aria-label="Waypoint ${i+1} ${axis.toUpperCase()}"></label>`).join("")}
    <button class="button" data-remove-pin="${i}" aria-label="Remove waypoint ${i+1}">×</button></div>`).join("");
  return `<div class="field"><span>Waypoints</span>${rows}<button type="button" class="button" data-add-pin>Add waypoint</button></div>`;
}

export function bindWaypointFields(root, edge, refresh) {
  const points = () => edge.waypoints || [];
  root.querySelector("[data-add-pin]").onclick = () => {
    const point = edgeScene(state.board).geometry(edge)?.handles.at(-1);
    if (point) update(edge, [...points(), point], refresh);
  };
  for (const el of root.querySelectorAll("[data-coordinate]")) el.onchange = () => {
    const value = el.valueAsNumber, index = Number(el.dataset.index), axis = el.dataset.coordinate;
    if (!Number.isFinite(value)) { el.value = points()[index][axis]; return; }
    if (points()[index][axis] !== value) update(edge, points().map((p,i) => i === index ? { ...p, [axis]: value } : p), refresh);
  };
  for (const el of root.querySelectorAll("[data-remove-pin]")) el.onclick = () =>
    update(edge, points().filter((_, i) => i !== Number(el.dataset.removePin)), refresh);
  if (edge.locked) root.querySelectorAll("[data-coordinate],[data-remove-pin],[data-add-pin]").forEach(el => el.disabled = true);
}

export class WaypointHandles {
  constructor(canvas) {
    this.canvas = canvas;
    this.host = document.querySelector(".waypoint-handles");
    this.host.addEventListener("pointerdown", event => this.drag(event));
    this.host.addEventListener("keydown", event => {
      const handle = event.target.closest("button");
      if (!handle || !this.edge) return;
      const index = Number(handle.dataset.index);
      if (handle.dataset.kind === "pin" && ["Delete", "Backspace"].includes(event.key)) {
        event.preventDefault(); event.stopPropagation();
        update(this.edge, this.edge.waypoints.filter((_, i) => i !== index), () => this.canvas.refresh("waypoints"));
      }
    });
    this.host.addEventListener("click", event => {
      const button = event.target.closest("[data-kind=insert]");
      if (!button || event.detail !== 0 || !this.edge) return;
      const index = Number(button.dataset.index), pts = [...(this.edge.waypoints || [])];
      pts.splice(index, 0, this.geometry.handles[index]);
      update(this.edge, pts, () => this.canvas.refresh("waypoints"));
    });
  }

  sync(edge, geometry) {
    if (this.cancel) return;
    this.edge = edge;
    this.geometry = geometry;
    this.host.replaceChildren();
    if (!edge || !geometry) return;
    const handle = (point, index, insert) => {
      const button = document.createElement("button");
      button.type = "button";
      button.dataset.kind = insert ? "insert" : "pin";
      button.dataset.index = index;
      button.style.left = point.x + "px";
      button.style.top = point.y + "px";
      const label = insert ? `Insert waypoint on segment ${index+1}` : `Move waypoint ${index+1}`;
      button.setAttribute("aria-label", label);
      button.title = insert ? label : label + " (Delete to remove)";
      this.host.append(button);
    };
    geometry.handles.forEach((p,i) => handle(p, i, true));
    (edge.waypoints || []).forEach((p,i) => handle(p, i, false));
  }

  drag(event) {
    const handle = event.target.closest("button");
    const { canvas, edge } = this;
    if (!handle || event.button !== 0 || this.cancel || !edge || edge.locked || canvas.shouldPan(event)) return;
    event.preventDefault(); event.stopPropagation();
    handle.focus({ preventScroll: true });
    const board = state.board, index = Number(handle.dataset.index), insert = handle.dataset.kind === "insert";
    const original = edge.waypoints || [], offset = canvas.screenToWorld({x:event.clientX, y:event.clientY});
    const initial = insert ? this.geometry.handles[index] : original[index];
    const controller = new AbortController(), options = { signal: controller.signal };
    let point = initial;
    const move = e => {
      if (e.pointerId !== event.pointerId) return;
      if (state.board !== board || state.selectedEdge !== edge.id || canvas.isGesturing()) return finish(false);
      const p = canvas.screenToWorld({x:e.clientX, y:e.clientY});
      point = { x: initial.x + p.x - offset.x, y: initial.y + p.y - offset.y };
      handle.style.left = point.x + "px"; handle.style.top = point.y + "px";
      const points = original.slice(); points.splice(index, insert ? 0 : 1, point);
      // Preview only. Persistence and undo see a single edit on release.
      canvas.renderWaypointPreview(edge, points);
    };
    const finish = save => {
      controller.abort(); this.cancel = null;
      if (save && board === state.board && (insert || point.x !== initial.x || point.y !== initial.y)) {
        const points = original.slice(); points.splice(index, insert ? 0 : 1, point);
        update(edge, points, () => canvas.refresh("waypoints"));
        this.host.querySelector(`[data-kind=pin][data-index="${index}"]`)?.focus({ preventScroll: true });
      } else canvas.refresh("waypoints");
    };
    this.cancel = () => finish(false);
    document.addEventListener("pointermove", move, options);
    document.addEventListener("pointerup", e => {
      if (e.pointerId !== event.pointerId) return;
      move(e);
      if (this.cancel) finish(true);
    }, options);
    document.addEventListener("pointercancel", e => { if (e.pointerId === event.pointerId) finish(false); }, options);
    document.addEventListener("keydown", e => {
      if (e.key === "Escape") { e.stopImmediatePropagation(); finish(false); }
    }, { ...options, capture: true });
    window.addEventListener("blur", this.cancel, options);
  }
}
