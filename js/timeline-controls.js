import { tool } from "./icons.js";
import { commit, newNode, snapshot, state } from "./state.js";
import { attachNodeToAxis, reflowAxis } from "./axis-bindings.js";
import { defaultDates, dayNumber, daySpan, isoDate } from "./timeline.js";
import { escapeHtml, uid } from "./utils.js";

function dateField(label, key, value, min, max, required = true) {
  return `<label class="field">${label}<input type="date" data-date="${key}" value="${escapeHtml(value || "")}"
    ${min ? `min="${escapeHtml(min)}"` : ""} ${max ? `max="${escapeHtml(max)}"` : ""} ${required ? "required" : ""}></label>`;
}

export function axisDates(axis = defaultDates()) {
  return dateField("Timeline start", "startDate", axis.startDate) + dateField("Timeline end", "endDate", axis.endDate);
}

export function newTimelineFields() {
  return axisDates() + '<label class="field">Lane names (comma separated)<input data-lane-names value="Events"></label>';
}

export function readTimelineFields(form) {
  const startDate = form.querySelector('[data-date="startDate"]').value;
  const end = form.querySelector('[data-date="endDate"]');
  const endDate = end.value;
  end.setCustomValidity(dayNumber(endDate) > dayNumber(startDate) ? "" : "Choose an end date after the start date.");
  if (!end.reportValidity()) return null;
  const lanes = form.querySelector("[data-lane-names]").value.split(",").map(s => s.trim())
    .filter(Boolean).map(name => ({id: uid("lane"), name}));
  return { startDate, endDate, lanes };
}

export function timelineFields(axis) {
  const rows = axis.lanes.map(lane => `<div class="timeline-lane-row">
    <input aria-label="Lane name" data-lane-name="${escapeHtml(lane.id)}" value="${escapeHtml(lane.name)}" required>
    ${tool("X", "Remove " + lane.name, `data-remove-lane="${escapeHtml(lane.id)}" ${axis.lanes.length === 1 ? "disabled" : ""}`)}</div>`).join("");
  return `<div class="property-row">${axisDates(axis)}</div><div class="field"><div class="field-heading"><span>Lanes</span>${tool("ListPlus","Add lane","data-add-lane")}</div>${rows}</div>
    <div class="head-tools">${tool("DiamondPlus","Add milestone",'data-add-dated="milestone"', true)}
    ${tool("CalendarPlus","Add event",'data-add-dated="event"', true)}</div>`;
}

export function eventFields(node, axis) {
  const b = node.axisBinding;
  return '<div class="property-row">' + dateField("Start date", "value", b.value, axis.startDate, b.endDate || axis.endDate) +
    dateField("End date (optional)", "endDate", b.endDate, b.value, axis.endDate, false) + '</div>' +
    `<label class="field">Lane<select data-event-lane aria-label="Lane">${axis.lanes.map(lane =>
      `<option value="${escapeHtml(lane.id)}" ${lane.id === b.laneId ? "selected" : ""}>${escapeHtml(lane.name)}</option>`).join("")}</select></label>`;
}

export function bindTimelineControls(root, item, kind, onChange, rerender) {
  const axis = kind === "axis" ? item : state.board.axes.find(a => a.id === item.axisBinding?.axisId);
  if (axis?.mode !== "date") return;
  const finish = () => { reflowAxis(axis.id); commit("timeline", false); onChange(); rerender(); };
  for (const input of root.querySelectorAll("[data-date]")) {
    input.addEventListener("change", () => {
      input.setCustomValidity("");
      const key = input.dataset.date;
      const value = input.value;
      if (kind === "axis") {
        const start = key === "startDate" ? value : axis.startDate;
        const end = key === "endDate" ? value : axis.endDate;
        const clipped = state.board.nodes.some(({axisBinding: b}) =>
          b?.axisId === axis.id && (b.value < start || (b.endDate || b.value) > end));
        if (!(dayNumber(end) > dayNumber(start))) input.setCustomValidity("Choose an end date after the start date.");
        else if (clipped) input.setCustomValidity("Keep the dates of attached cards inside the timeline.");
      }
      if (value && !Number.isFinite(dayNumber(value))) input.setCustomValidity("Enter a calendar date from year 0001 through 9999.");
      if (!input.reportValidity()) return;
      snapshot("Edit timeline date");
      const target = kind === "axis" ? axis : item.axisBinding;
      target[key] = value;
      if (kind === "node" && target.value === target.endDate) delete target.endDate;
      finish();
    });
  }
  root.querySelector("[data-event-lane]")?.addEventListener("change", event => {
    snapshot("Move to lane"); item.axisBinding.laneId = event.target.value; finish();
  });
  for (const input of root.querySelectorAll("[data-lane-name]")) input.onchange = () => {
    const name = input.value.trim();
    if (!name) { rerender(); return; }
    snapshot("Rename timeline lane");
    axis.lanes.find(lane => lane.id === input.dataset.laneName).name = name;
    finish();
  };
  for (const button of root.querySelectorAll("[data-remove-lane]")) button.onclick = () => {
    if (axis.lanes.length === 1) return;
    snapshot("Remove timeline lane");
    axis.lanes = axis.lanes.filter(lane => lane.id !== button.dataset.removeLane);
    finish();
  };
  const addLane = root.querySelector("[data-add-lane]");
  if (addLane) addLane.onclick = () => {
    snapshot("Add timeline lane");
    axis.lanes.push({ id: uid("lane"), name: `Lane ${axis.lanes.length + 1}` });
    finish();
    const input = [...root.querySelectorAll("[data-lane-name]")].at(-1);
    input?.focus(); input?.select();
  };
  for (const button of root.querySelectorAll("[data-add-dated]")) button.onclick = () => {
    const event = button.dataset.addDated === "event";
    snapshot(event ? "Add timeline event" : "Add milestone");
    const node = newNode({title: event ? "Event" : "Milestone", w: 180, h: 82, color: axis.color});
    state.board.nodes.push(node);
    attachNodeToAxis(node, axis, axis.startDate);
    if (event) node.axisBinding.endDate = isoDate(dayNumber(axis.startDate) + Math.max(1, Math.round(daySpan(axis) / 3)));
    state.selected = new Set([node.id]); state.selectedEdge = null;
    finish();
  };
}
