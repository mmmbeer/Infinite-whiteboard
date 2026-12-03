import assert from "node:assert/strict";
import { test } from "node:test";
import { installBrowserStorage } from "./idb-stub.mjs";
import { emptyBoard, historyEntries, state, undo, redo } from "../js/state.js";
import { guessColumns, insertTable, mapTable, parseTable } from "../js/table-import.js";
import { rectsIntersect } from "../js/utils.js";

installBrowserStorage();

test("CSV and TSV preserve quoted separators, line breaks, escaped quotes, empty cells and BOM", () => {
  const data = parseTable('\uFEFFEvent,Details,Tags,Date,Lane\r\n"Freeze, thaw","said ""go""\nthen left","land;ice",2/29/2024,Arctic\r\n,,,,\r\n',",");
  const [record] = mapTable(data,guessColumns(data[0]),true);
  assert.deepEqual(record,{ title:"Freeze, thaw", description:'said "go"\nthen left',tags:["land","ice"],date:"2024-02-29",end:"",lane:"Arctic" });
  assert.deepEqual(parseTable('A\t"B\tC"\rD\t',"\t"),[["A","B\tC"],["D",""]]);
  assert.throws(() => parseTable('a,"unfinished',","),/Unclosed/);
  assert.throws(() => mapTable([data[0],["X","","","2/29/1900",""]],guessColumns(data[0]),true), /Row 2/);
  assert.throws(() => mapTable([data[0],["","","","1850",""]],guessColumns(data[0]),true), /title/);
});

test("missing lane names use the default lane even when a named lane comes first", () => {
  state.board = emptyBoard();
  const rows = [["Title","Date","Lane"],["Named","2020","Research"],["Unassigned","2020",""]];
  insertTable(mapTable(rows,guessColumns(rows[0]),true),{x:0,y:0});
  const axis = state.board.axes[0];
  assert.equal(state.board.nodes[1].axisBinding.laneId,axis.lanes.find(l => l.name === "Events").id);
});

test("40 records create one editable timeline, reuse named lanes, and undo in one step", () => {
  state.board = emptyBoard();
  const header = ["Details","Lane","Date","Event","End"];
  const rows = Array.from({length:40},(_,i) => ["Notes", i%2 ? "Science" : "Policy", String(1800+Math.floor(i/4)), "Event "+i, i===8 ? "1804" : ""]);
  const records = mapTable([header,...rows],guessColumns(header),true);
  const before = historyEntries().length;
  assert.equal(insertTable(records,{x:-300,y:200},"","History"),40);
  const axis = state.board.axes[0], nodes = state.board.nodes;
  assert.equal(historyEntries().length,before+1); assert.equal(axis.lanes.length,2);
  assert.equal(axis.startDate,"1800-01-01"); assert.equal(axis.endDate,"1809-01-01");
  assert.equal(nodes[8].axisBinding.endDate,"1804-01-01");
  assert.ok(nodes.every(n => n.axisBinding.axisId === axis.id));
  for (let i=0;i<nodes.length;i++) for (const other of nodes.slice(i+1)) assert.equal(rectsIntersect(nodes[i],other),false);
  insertTable([{...records[0],date:"1700-01-01"}],{x:0,y:0},axis.id);
  assert.equal(axis.lanes.length,2); assert.equal(axis.startDate,"1700-01-01");
  undo(); assert.equal(state.board.axes[0].startDate,"1800-01-01");
  undo(); assert.equal(state.board.axes.length,0); assert.equal(state.board.nodes.length,0);
  redo(); assert.equal(state.board.nodes.length,40);
});
