import { dayNumber, isoDate } from "./timeline.js";

export const presets = {
  days:   { label: "Daily planning", spacing: 112 },
  weeks:  { label: "Weekly planning", spacing: 16 },
  months: { label: "Monthly roadmap", spacing: 4 },
  years:  { label: "Years", spacing: 0.4 },
  number: { label: "Numeric values", spacing: 12 },
  eras:   { label: "Eras or stages", spacing: 192 },
};

function monday(timestamp = Date.now()) {
  const now = new Date(Number.isFinite(timestamp) ? timestamp : Date.now());
  const day = Date.UTC(now.getFullYear(), now.getMonth(), now.getDate()) / 86400000;
  return isoDate(day - (now.getDay() + 6) % 7);
}

export function normalizeRuler(input = {}) {
  const preset = Object.hasOwn(presets, input?.preset) ? input.preset : "weeks";
  const stages = Array.isArray(input?.stages) ? input.stages.filter(s => typeof s === "string" && s.trim()) : [];
  return {
    visible: input?.visible !== false, orientation: input?.orientation === "y" ? "y" : "x", preset,
    anchor: Number.isFinite(input?.anchor) ? input.anchor : 0,
    value: Number.isFinite(input?.value) ? input.value : 0,
    date: Number.isFinite(dayNumber(input?.date)) ? input.date : monday(),
    spacing: Number.isFinite(input?.spacing) && input.spacing > 0 ? input.spacing : presets[preset].spacing,
    stages: stages.length ? stages : ["Planning", "Design", "Build", "Launch"],
  };
}

// Old boards can have several unrelated timelines. Use the first visible one to calibrate the ruler once.
export function initialRuler(axes, createdAt) {
  const axis = axes.find(a => !a.hidden && a.mode !== "ruler");
  if (!axis) return normalizeRuler({ date: monday(createdAt) });
  const base = { orientation: axis.orientation, anchor: axis[axis.orientation] };
  if (axis.mode === "date") {
    const spacing = axis.length / (dayNumber(axis.endDate) - dayNumber(axis.startDate));
    const preset = spacing >= 80 ? "days" : spacing >= 12 ? "weeks" : spacing >= 2 ? "months" : "years";
    return normalizeRuler({ ...base, preset, spacing, date: axis.startDate });
  }
  if (axis.mode === "number") return normalizeRuler({ ...base, preset: "number", value: axis.min, spacing: axis.length / (axis.max - axis.min) });
  return normalizeRuler({ ...base, preset: "eras", stages: axis.eras, spacing: axis.length / Math.max(1, axis.eras.length - 1) });
}

function niceStep(minimum) {
  const power = 10 ** Math.floor(Math.log10(minimum));
  return ([1, 2, 5, 10].find(n => n * power >= minimum) || 10) * power;
}

const firstDay = dayNumber("0001-01-01"), lastDay = dayNumber("9999-12-31");
export function rulerValueLabel(scale, position, zoom) {
  const units = (position - scale.anchor) / scale.spacing;
  if (scale.preset === "number") {
    const value = scale.value + units;
    const decimals = Math.min(12, Math.max(2, Math.ceil(Math.log10(scale.spacing * zoom))));
    return String(Number(value.toFixed(decimals)));
  }
  if (scale.preset === "eras") {
    if (units < 0) return `Before ${scale.stages[0]}`;
    if (units > scale.stages.length - 1) return `After ${scale.stages.at(-1)}`;
    return scale.stages[Math.round(units)];
  }
  const day = dayNumber(scale.date) + Math.round(units);
  if (day < firstDay) return "Before 0001-01-01";
  if (day > lastDay) return "After 9999-12-31";
  return isoDate(day);
}

function calendarGrid(minDays) {
  if (minDays <= 1) return { days: 1 };
  if (minDays <= 7) return { days: 7 };
  if (minDays <= 14) return { days: 14 };
  for (const months of [1, 3, 6]) if (minDays <= months * 28) return { months };
  return { months: 12 * niceStep(Math.max(1, minDays / 365)) };
}

function monthStart(index) {
  const date = new Date(0);
  date.setUTCFullYear(Math.floor(index / 12), index % 12, 1);
  return date.getTime() / 86400000;
}

// Generate by index so a far-away viewport costs the same as one at the origin.
function visitSteps(low, high, step, visit) {
  const first = Math.ceil(low / step), last = Math.floor(high / step);
  if (!Number.isSafeInteger(first) || !Number.isSafeInteger(last)) return;
  for (let i = 0; i <= last - first && i < 4096; i++) visit((first + i) * step);
}

function calendarMarks(low, high, minDays, visit) {
  low = Math.max(firstDay, low);
  high = Math.min(lastDay, high);
  if (low > high) return;
  const grid = calendarGrid(minDays);
  if (grid.days) {
    const offset = grid.days === 1 ? 0 : 4; // 1970-01-05 was a Monday.
    visitSteps(low - offset, high - offset, grid.days, n => {
      const day = n + offset;
      visit(day, isoDate(day));
    });
    return;
  }
  const monthIndex = day => {
    const d = new Date(Math.floor(day) * 86400000);
    return d.getUTCFullYear() * 12 + d.getUTCMonth();
  };
  visitSteps(monthIndex(low), monthIndex(high), grid.months, index => {
    const day = monthStart(index);
    if (day >= low && day <= high) {
      const date = isoDate(day);
      visit(day, grid.months >= 12 ? date.slice(0, 4) : date.slice(0, 7));
    }
  });
}

export function rulerTicks(scale, start, end, zoom) {
  const pixels = scale.spacing * zoom;
  if (!(pixels > 0) || !Number.isFinite(pixels) || !(end > start)) return [];
  const marks = new Map();
  const calendar = scale.preset !== "number" && scale.preset !== "eras";
  const origin = calendar ? dayNumber(scale.date) : scale.preset === "eras" ? 0 : scale.value;
  const low = (start - scale.anchor) / scale.spacing;
  const high = (end - scale.anchor) / scale.spacing;
  function mark(delta, label, major) {
    marks.set(delta, { position: scale.anchor + delta * scale.spacing, label, major });
  }
  if (calendar) {
    for (const [pitch, major] of [[12, false], [80, true]]) {
      calendarMarks(origin + low, origin + high, pitch / pixels, (day, label) => mark(day - origin, label, major));
    }
  } else if (scale.preset === "eras") {
    const stride = Math.max(1, Math.ceil(80 / pixels));
    visitSteps(Math.max(0, low), Math.min(scale.stages.length - 1, high), 1, i => mark(i, scale.stages[i], i % stride === 0));
  } else {
    const step = niceStep(80 / pixels);
    const divisions = step * pixels >= 100 ? 5 : 4;
    visitSteps(low, high, step / divisions, delta => mark(delta, "", false));
    visitSteps(low, high, step, delta => mark(delta, String(Number((origin + delta).toPrecision(12))), true));
  }
  return [...marks.values()].sort((a, b) => a.position - b.position);
}
