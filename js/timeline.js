import { clamp, uid } from "./utils.js";

const dayMs = 86400000;
export const isoDate = day => new Date(day * dayMs).toISOString().slice(0, 10);

export function dayNumber(value) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value) || value.startsWith("0000")) return NaN;
  const day = Date.parse(value + "T00:00:00Z") / dayMs;
  return Number.isFinite(day) && isoDate(day) === value ? day : NaN;
}

export function defaultDates() {
  const today = Math.floor(Date.now() / dayMs);
  return { startDate: isoDate(today), endDate: isoDate(today + 30) };
}

export function initializeTimeline(axis) {
  if (!Number.isFinite(dayNumber(axis.startDate)) || !(dayNumber(axis.endDate) > dayNumber(axis.startDate))) {
    Object.assign(axis, defaultDates());
  }
  axis.lanes = Array.isArray(axis.lanes) ? axis.lanes.filter(lane => lane?.id && typeof lane.name === "string") : [];
  if (!axis.lanes.length) axis.lanes.push({ id: uid("lane"), name: "Events" });
}

export const daySpan = axis => dayNumber(axis.endDate) - dayNumber(axis.startDate);
export const dateRatio = (axis, value) => clamp((dayNumber(value) - dayNumber(axis.startDate)) / daySpan(axis), 0, 1);
export const dateAt = (axis, position) => isoDate(dayNumber(axis.startDate) +
  Math.round(clamp((position - axis[axis.orientation]) / axis.length, 0, 1) * daySpan(axis)));

export function dateTicks(axis) {
  const days = daySpan(axis);
  const count = Math.min(days, 24, Math.max(1, Math.floor(axis.length / 110)));
  return Array.from({length: count + 1}, (_, index) => {
    const offset = Math.round(index * days / count);
    return { value: isoDate(dayNumber(axis.startDate) + offset), ratio: offset / days };
  });
}

export function laneLayout(axis, nodes) {
  const horizontal = axis.orientation === "x";
  const sizes = new Map();
  const intervals = new Map();
  for (const node of nodes) {
    const binding = node.axisBinding;
    if (binding?.axisId !== axis.id) continue;
    const size = horizontal ? binding.baseH ?? node.h : binding.baseW ?? node.w;
    if (axis.stackEvents) {
      const start = dateRatio(axis, binding.value) * axis.length;
      const length = horizontal ? binding.baseW ?? node.w : binding.baseH ?? node.h;
      const range = dayNumber(binding.endDate) > dayNumber(binding.value);
      const spans = intervals.get(binding.laneId) || [];
      spans.push({ id: node.id, size, start: range ? start : start-length/2,
        end: range ? dateRatio(axis, binding.endDate)*axis.length : start+length/2 });
      intervals.set(binding.laneId, spans);
    }
    sizes.set(binding.laneId, Math.max(sizes.get(binding.laneId) || 0, size));
  }
  let offset = horizontal ? 52 : 108;
  return axis.lanes.map(lane => {
    const start = offset;
    const height = Math.max(sizes.get(lane.id) || 0, horizontal ? 80 : 160);
    const rowEnds = [], positions = new Map();
    const spans = intervals.get(lane.id) || [];
    let extent = height;
    let active = [];
    for (const span of spans.sort((a,b) => a.start-b.start)) {
      if (axis.compactRows) {
        // Only neighboring dates constrain this card. A short range bar needs less room than a note.
        active = active.filter(other => other.end + 12 > span.start);
        let top = 0;
        for (const other of active) {
          if (top + span.size + 26 <= other.top) break;
          top = Math.max(top, other.bottom + 26);
        }
        active.push({ end: span.end, top, bottom: top + span.size });
        active.sort((a, b) => a.top - b.top);
        positions.set(span.id, start + top);
        extent = Math.max(extent, top + span.size);
      } else {
        let row = rowEnds.findIndex(end => end + 12 <= span.start);
        if (row === -1) row = rowEnds.length;
        rowEnds[row] = span.end;
        positions.set(span.id, start + row*(height+16));
        extent = Math.max(extent, (row + 1) * height + row * 16);
      }
    }
    offset += extent + 46;
    return { ...lane, offset: start, positions, extent };
  });
}

export function positionDatedNode(node, axis, lanes) {
  const binding = node.axisBinding;
  binding.baseW ??= node.w;
  binding.baseH ??= node.h;
  if (!Number.isFinite(dayNumber(binding.value))) binding.value = axis.startDate;
  const lane = lanes.find(entry => entry.id === binding.laneId) || lanes[0];
  binding.laneId = lane.id;
  const horizontal = axis.orientation === "x";
  const along = axis.orientation, across = horizontal ? "y" : "x", size = horizontal ? "w" : "h";
  node.w = binding.baseW;
  node.h = binding.baseH;
  const start = axis[along] + dateRatio(axis, binding.value) * axis.length;
  if (dayNumber(binding.endDate) > dayNumber(binding.value)) {
    node[size] = Math.max(1, axis[along] + dateRatio(axis, binding.endDate) * axis.length - start);
    node[along] = start;
  } else {
    node[along] = start - node[size] / 2;
  }
  node[across] = axis[across] + (lane.positions.get(node.id) ?? lane.offset);
}

export function moveDatedNode(node, axis, delta, nodes) {
  const binding = node.axisBinding;
  const start = dayNumber(binding.value);
  const duration = binding.endDate ? dayNumber(binding.endDate) - start : 0;
  const shift = Math.round(delta[axis.orientation] / axis.length * daySpan(axis));
  const moved = clamp(start + shift, dayNumber(axis.startDate), dayNumber(axis.endDate) - duration);
  binding.value = isoDate(moved);
  if (binding.endDate) binding.endDate = isoDate(moved + duration);
  const across = axis.orientation === "x" ? "y" : "x";
  const position = node[across] - axis[across];
  const lanes = laneLayout(axis, nodes);
  const distance = lane => axis.stackEvents ? Math.max(lane.offset-position, position-lane.offset-lane.extent, 0) : Math.abs(lane.offset-position);
  binding.laneId = lanes.reduce((best, lane) => distance(lane) < distance(best) ? lane : best).id;
}

export function timelineBounds(axis, nodes) {
  const lanes = laneLayout(axis, nodes);
  const last = lanes.at(-1).offset + (axis.stackEvents ? lanes.at(-1).extent : 0);
  return { x: axis.x, y: axis.y, w: axis.orientation === "x" ? axis.length : last + 100,
    h: axis.orientation === "x" ? last + 50 : axis.length };
}

export function reflowTimelines(board) {
  for (const axis of board.axes) {
    if (axis.mode !== "date") continue;
    const members = board.nodes.filter(node => node.axisBinding?.axisId === axis.id);
    for (const node of members) {
      if (!axis.lanes.some(lane => lane.id === node.axisBinding.laneId)) node.axisBinding.laneId = axis.lanes[0].id;
    }
    const lanes = laneLayout(axis, members);
    for (const node of members) positionDatedNode(node, axis, lanes);
  }
}
