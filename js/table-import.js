import { newAxis } from "./axes.js";
import { commit, newNode, snapshot, state } from "./state.js";
import { dayNumber, isoDate } from "./timeline.js";
import { uid } from "./utils.js";

export function parseTable(text, delimiter) {
  text = text.replace(/^\uFEFF/, "");
  const rows = [];
  let row = [], field = "", quoted = false, closed = false;
  function endCell() { row.push(field); field = ""; closed = false; }
  function endRow() { endCell(); rows.push(row); row = []; }
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c !== '"') field += c;
      else if (text[i+1] === '"') { field += '"'; i++; }
      else { quoted = false; closed = true; }
    } else if (c === delimiter) endCell();
    else if (c === "\n" || c === "\r") {
      if (c === "\r" && text[i+1] === "\n") i++;
      endRow();
    } else if (c === '"' && !field && !closed) quoted = true;
    else if (closed) throw Error(`Unexpected text after a closing quote in row ${rows.length+1}.`);
    else field += c;
  }
  if (quoted) throw Error(`Unclosed quote in row ${rows.length+1}.`);
  if (field || closed || row.length) endRow();
  if (!rows.some(cells => cells.some(cell => cell.trim()))) throw Error("The table is empty.");
  return rows;
}

export const columnNames = {
  title: ["Title", "Name", "Event", "Card title"], description: ["Description", "Notes", "Details"],
  tags: ["Tags", "Tag", "Keywords"], date: ["Date", "Start date", "Start", "Year"],
  end: ["End date", "End"], lane: ["Lane", "Track", "Swimlane"]
};

export function guessColumns(firstRow) {
  const names = firstRow.map(cell => cell.trim().toLowerCase());
  return Object.fromEntries(Object.entries(columnNames).map(([key, aliases]) =>
    [key, names.findIndex(name => aliases.some(alias => alias.toLowerCase() === name))]));
}

function dateValue(value, row) {
  let iso = value;
  const us = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(value);
  if (us) iso = `${us[3]}-${us[1].padStart(2,"0")}-${us[2].padStart(2,"0")}`;
  if (/^\d{4}$/.test(value)) iso += "-01-01";
  if (!Number.isFinite(dayNumber(iso))) throw Error(`Row ${row}: "${value}" needs a valid YYYY-MM-DD, M/D/YYYY, or four-digit year.`);
  return iso;
}

export function mapTable(rows, columns, header) {
  if (!(columns.title >= 0)) throw Error("Choose a title column.");
  const fields = Object.values(columns).filter(i => i >= 0);
  if (new Set(fields).size !== fields.length) throw Error("Choose a different column for each field.");
  if (columns.date < 0 && (columns.end >= 0 || columns.lane >= 0)) throw Error("Choose a date column to use end dates or lanes.");
  const records = [];
  rows.forEach((cells, i) => {
    if (header && i === 0 || !cells.some(c => c.trim())) return;
    const get = key => (cells[columns[key]] || "").trim();
    const title = get("title");
    if (!title) throw Error(`Row ${i+1} needs a title.`);
    const date = get("date") && dateValue(get("date"), i+1);
    const end = get("end") && dateValue(get("end"), i+1);
    const lane = get("lane");
    if (!date && (end || lane)) throw Error(`Row ${i+1} needs a start date for its lane or end date.`);
    if (end && end < date) throw Error(`Row ${i+1} ends before its start date.`);
    records.push({ title, description: get("description"), tags: [...new Set(get("tags").split(/[,;]/).map(s => s.trim()).filter(Boolean))],
      date, end, lane });
  });
  if (!records.length) throw Error("There are no data rows to import.");
  return records;
}

// Prepare all rows and axis changes before recording a single history entry.
export function insertTable(records, point, targetId, title) {
  const board = state.board;
  const dated = records.filter(r => r.date);
  const target = targetId && board.axes.find(a => a.id === targetId && a.mode === "date" && !a.locked && !a.hidden);
  if (targetId && !target) throw Error("Choose an available date timeline.");
  let axis;
  if (dated.length) {
    let startDate = target?.startDate || dated[0].date, endDate = target?.endDate || dated[0].date;
    for (const r of dated) {
      if (r.date < startDate) startDate = r.date;
      if ((r.end || r.date) > endDate) endDate = r.end || r.date;
    }
    if (startDate === endDate) {
      if (endDate === "9999-12-31") startDate = isoDate(dayNumber(startDate)-1);
      else endDate = isoDate(dayNumber(endDate)+1);
    }
    const lanes = target ? structuredClone(target.lanes) : [];
    const known = new Set(lanes.map(l => l.name));
    for (const r of dated) {
      const name = r.lane || target?.lanes[0]?.name || "Events";
      if (!known.has(name)) { lanes.push({ id: uid("lane"), name }); known.add(name); }
    }
    axis = target ? { ...target, lanes, startDate, endDate } :
      newAxis({ ...point, mode: "date", label: title || "Imported timeline", lanes, startDate, endDate,
        length: Math.max(900, Math.ceil(dated.length / lanes.length) * 250) });
    axis.stackEvents = true;
  }
  const lanes = new Map(axis?.lanes.map(l => [l.name,l.id]));
  let unbound = 0;
  const nodes = records.map(row => {
    const node = newNode({ title: row.title, description: row.description, content: row.description, tags: row.tags,
      w: 220, h: 100, x: point.x, y: point.y });
    if (row.date) {
      node.axisBinding = { axisId: axis.id, value: row.date, laneId: lanes.get(row.lane || target?.lanes[0]?.name || "Events"), snap: true };
      if (row.end && row.end !== row.date) node.axisBinding.endDate = row.end;
    } else {
      node.x += (unbound % 4) * 244;
      node.y += Math.floor(unbound / 4) * 124 - (axis ? Math.ceil((records.length-dated.length)/4)*124 + 40 : 0);
      unbound++;
    }
    return node;
  });
  snapshot("Import spreadsheet");
  if (target && axis) Object.assign(target, axis);
  else if (axis) board.axes.push(axis);
  for (const node of nodes) board.nodes.push(node);
  state.selected = new Set(nodes.map(n => n.id)); state.selectedEdge = null;
  commit("spreadsheet", false);
  return nodes.length;
}
