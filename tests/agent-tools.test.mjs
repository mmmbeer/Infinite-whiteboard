import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import { installBrowserStorage } from "./idb-stub.mjs";
import { applyBatch, inspectBoard } from "../js/agent-tools.js";
import { newNode, emptyBoard, state, historyEntries, undo, redo } from "../js/state.js";

installBrowserStorage();
beforeEach(() => {
  state.board = emptyBoard("board");
  state.board.nodes.push(newNode({ id: "notes", title: "Notes" }));
  state.selected = new Set(["notes"]); state.selectedEdge = null;
});

test("a three-tier skill tree and selection changes undo and redo together", () => {
  const before = historyEntries().length;
  const ops = ["Novice", "Apprentice", "Master"].map((title,i) => ({ op:"create_card", title, ref:title, x:i*300, y:0 }));
  const result = applyBatch({ boardId:"board", actions: [...ops,
    { op:"connect_cards", from:"Novice", to:"Apprentice" }, { op:"connect_cards", from:"Apprentice", to:"Master" },
    { op:"set_selection", ids:["Apprentice","Master"] }, { op:"update_selection", changes:{ tags:["training"] } }] });
  assert.equal(historyEntries().length, before+1);
  assert.deepEqual(state.board.edges.map(e => [e.from,e.to]), [
    [result.refs.Novice,result.refs.Apprentice],[result.refs.Apprentice,result.refs.Master]]);
  assert.deepEqual(state.board.nodes.at(-1).tags, ["training"]);
  const copy = inspectBoard(); copy.board.nodes[0].title = "Changed";
  assert.equal(state.board.nodes[0].title, "Notes");
  undo(); assert.equal(state.board.nodes.length,1); assert.deepEqual([...state.selected],["notes"]);
  redo(); assert.equal(state.board.nodes.length,4); assert.deepEqual([...state.selected],result.selection);
});

test("invalid batches preserve content, selection, history and redo", () => {
  applyBatch({ actions:[{op:"create_card",title:"Temporary"}] }); undo();
  const before = inspectBoard(), history = historyEntries();
  const first = [{op:"update_selection",changes:{title:"Edited"}},{op:"create_card",title:"New",ref:"new"}];
  for (const last of [
    {op:"connect_cards",from:"new",to:"missing"}, {op:"create_card",ref:"new",title:"Duplicate"},
    {op:"update_selection",changes:{id:"replacement"}}, {op:"set_selection",ids:["missing"]},
    {op:"create_card",title:"Zero height",h:0}, {op:"create_card",title:"No position",x:NaN},
  ]) {
    assert.throws(() => applyBatch({actions:[...first,last]}));
    assert.deepEqual(inspectBoard(),before); assert.deepEqual(historyEntries(),history);
  }
  assert.throws(() => applyBatch({boardId:"other",actions:first}), /active board/);
  assert.equal(redo(),true);
});

test("batch actions honor locked frames and reject duplicate connections", () => {
  state.board.groups.push({id:"frame",locked:true});
  state.board.nodes[0].groupId = "frame";
  assert.throws(() => applyBatch({actions:[{op:"update_selection",changes:{color:"#ff8000"}}]}), /locked/);
  state.board.groups[0].locked = false;
  const connect = {op:"connect_cards",from:"notes",to:"next"};
  assert.throws(() => applyBatch({actions:[{op:"create_card",ref:"next",title:"Next"},connect,connect]}), /already exists/);
  assert.equal(state.board.edges.length,0);
});
