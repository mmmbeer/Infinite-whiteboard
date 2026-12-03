import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import { installBrowserStorage } from "./idb-stub.mjs";
import { state, loadBoard, emptyBoard, newNode, normalizeBoard, undo, redo, commit, flushBoardSave, historyEntries, createCheckpoint } from "../js/state.js";
import { boardDb, historyDb } from "../js/database.js";
import { attachNodeToAxis, detachNodeFromAxis, nearestAxisValue, reflowAxis } from "../js/axis-bindings.js";
import { axisTicks, createAxis } from "../js/axes.js";
import { dayNumber, moveDatedNode } from "../js/timeline.js";
import { arrangeTree, prerequisites } from "../js/skill-tree.js";
import { newEdge } from "../js/connections.js";

installBrowserStorage();
await loadBoard();
beforeEach(() => { state.board = emptyBoard(); state.selected = new Set(); });

test("calendar days span leap day with exact endpoints in either orientation", () => {
  assert.ok(Number.isNaN(dayNumber("2023-02-29")));
  const axis = createAxis({x: 50, y: 120, mode: "date", startDate: "2024-02-25", endDate: "2024-03-06",
    lanes: [{id:"alpha", name:"Alpha"}, {id:"beta", name:"Beta"}]});
  axis.length = 1000;
  const a = newNode({w: 170, h: 100}), b = newNode({w: 140, h: 150});
  state.board.nodes.push(a, b);
  attachNodeToAxis(a, axis, "2024-02-29");
  attachNodeToAxis(b, axis, "2024-02-29");
  Object.assign(b.axisBinding, {endDate: "2024-03-02", laneId: "beta"});
  for (const orientation of ["x", "y"]) {
    axis.orientation = orientation;
    reflowAxis(axis.id);
    const horizontal = orientation === "x";
    const size = horizontal ? "w" : "h", across = horizontal ? "y" : "x";
    assert.equal(a[orientation] + a[size] / 2, axis[orientation] + 400);
    assert.equal(b[orientation], axis[orientation] + 400);
    assert.equal(b[size], 200);
    assert.ok(b[across] >= a[across] + a[horizontal ? "h" : "w"]);
    assert.equal(nearestAxisValue(axis, {[orientation]: b[orientation]}), "2024-02-29");
  }
  const ticks = axisTicks(axis);
  assert.deepEqual(ticks[0], {value: axis.startDate, ratio:0});
  assert.deepEqual(ticks.at(-1), {value: axis.endDate, ratio:1});
  moveDatedNode(b, axis, {x:0,y:10000}, state.board.nodes);
  assert.equal(b.axisBinding.value, "2024-03-04");
  assert.equal(b.axisBinding.endDate, "2024-03-06");
  reflowAxis(axis.id);
  assert.deepEqual(normalizeBoard(JSON.parse(JSON.stringify(state.board))).nodes, state.board.nodes);
  detachNodeFromAxis(b);
  assert.deepEqual([b.w,b.h], [140,150]);
});

test("tree layout handles shared prerequisites, reversed paths, locked frames and cycles", () => {
  const ids = ["root","left","right","shared","extra","unrelated","locked"];
  state.board.nodes = ids.map((id,i) => newNode({id, x: i*330, y: 10, w: 140 + i*20}));
  const [root,left,right,shared,extra,unrelated,locked] = state.board.nodes;
  state.board.groups.push({id:"frame",locked:true});
  locked.groupId = "frame";
  const path = (a,b,direction="forward") => ({...newEdge(a.id,b.id),direction,id:a.id+"-"+b.id});
  state.board.edges = [path(root,left),path(right,root,"backward"),path(left,shared),path(right,shared),
    path(shared,extra),path(extra,locked),{...path(unrelated,shared),hidden:true}];
  state.selected.add(root.id);
  const before = structuredClone(state.board.nodes);
  assert.equal(arrangeTree(), 6);
  assert.deepEqual(root,before[0]); assert.deepEqual(unrelated,before[5]); assert.deepEqual(locked,before[6]);
  assert.equal(left.y,right.y);
  assert.ok(left.x + left.w <= right.x || right.x + right.w <= left.x);
  assert.ok(shared.y >= left.y + left.h);
  assert.ok(extra.y >= shared.y + shared.h);
  const trace = prerequisites(shared.id);
  assert.deepEqual(trace.nodes, new Set(["root","left","right","shared"]));
  assert.equal(trace.edges.size,4);
  undo();
  assert.deepEqual(state.board.nodes,before);
  redo();
  state.board.edges.push(path(extra,left));
  assert.equal(arrangeTree(),6);
  assert.equal(prerequisites(shared.id).nodes.size,5);
  const outside = structuredClone(state.board.nodes.filter(node => !["left","shared"].includes(node.id)));
  arrangeTree(new Set(["left","shared"]));
  assert.deepEqual(state.board.nodes.filter(node => !["left","shared"].includes(node.id)),outside);
});

test("camera commits preserve persisted undo and redo without reading or writing snapshots", async () => {
  createCheckpoint("Before edit");
  state.board.title = "Changed";
  commit("title",false);
  undo();
  await new Promise(resolve => setTimeout(resolve, 300));
  const oldRecord = await historyDb.get(state.board.id);
  let writes = 0;
  const put = historyDb.put;
  historyDb.put = record => { writes++; return put(record); };
  const entries = historyEntries();
  try {
    for (let i=0; i<8; i++) {
      state.board.viewport.x += 10;
      commit("viewport",false);
    }
    await flushBoardSave();
    await new Promise(resolve => setTimeout(resolve, 300));
    assert.equal(writes,0);
    assert.deepEqual(historyEntries(),entries);
    assert.deepEqual(await historyDb.get(state.board.id),oldRecord);
    assert.deepEqual((await boardDb.get(state.board.id)).viewport,state.board.viewport);
    assert.ok(redo());
    assert.equal(state.board.title,"Changed");
  } finally { historyDb.put = put; }
});
