import assert from "node:assert/strict";
import { test } from "node:test";
import { installBrowserStorage } from "./idb-stub.mjs";
import { emptyBoard, loadBoard, newNode, normalizeBoard, state, undo, redo, historyEntries } from "../js/state.js";
import { effectiveNodeStyle, effectivePathType, frameAppearance, frameStyles, nodeStyles, palettes } from "../js/appearance.js";
import { anchorPoint } from "../js/path-geometry.js";
import { orthogonalPoints } from "../js/orthogonal.js";
import { cleanChildren } from "../js/clean-children.js";
import { movableBranch } from "../js/skill-tree.js";
import { newEdge } from "../js/connections.js";
import { rectsIntersect } from "../js/utils.js";

installBrowserStorage();
await loadBoard();

test("frame styles retain legacy outlines and survive nesting and normalization", () => {
  const board = normalizeBoard({ groups: [
    {id: "parent"}, {id: "child", parentId: "parent", frameStyle: "unknown"},
    ...frameStyles.map(([id]) => ({id, parentId: "parent", frameStyle: id})),
  ] });
  assert.equal(frameAppearance(board.groups[0]).line, "dashed");
  assert.equal(board.groups[1].frameStyle, "classic");
  assert.equal(frameAppearance(board.groups[1]).line, "dotted");
  for (const group of board.groups.slice(2)) {
    assert.equal(group.frameStyle, group.id);
    assert.equal(frameAppearance(group).id, group.id);
  }
});

test("old boards inherit board defaults and custom colors survive normalization", () => {
  assert.equal(palettes.length, 20);
  for (const { colors } of palettes) {
    assert.equal(new Set(colors).size, 9);
    assert.ok(colors.every(c => /^#[0-9a-f]{6}$/.test(c)));
  }
  for (const [nodeStyle] of nodeStyles) {
    const board = normalizeBoard({ nodes: [{ nodeStyle }] });
    assert.equal(effectiveNodeStyle(board.nodes[0], board.settings), nodeStyle);
  }
  const board = normalizeBoard({ version: 3, nodes: [{color: "#d8ff64"}], edges: [{}] });
  assert.equal(board.nodes[0].color, "#d8ff64");
  assert.equal(effectiveNodeStyle(board.nodes[0], board.settings), "classic");
  assert.equal(effectivePathType(board.edges[0], board.settings), "curved");
  Object.assign(board.settings, { nodeStyle: "note", connectionType: "orthogonal" });
  assert.equal(effectiveNodeStyle(board.nodes[0], board.settings), "note");
  assert.equal(effectivePathType(board.edges[0], board.settings), "orthogonal");
  board.nodes[0].nodeStyle = "frameless";
  board.edges[0].connectionType = "straight";
  const saved = normalizeBoard(structuredClone(board));
  assert.equal(effectiveNodeStyle(saved.nodes[0], saved.settings), "frameless");
  assert.equal(effectivePathType(saved.edges[0], saved.settings), "straight");
});

test("right-angle routes honor the side of both endpoints and clear unrotated cards", () => {
  const source = {x: 0, y: 0, w: 100, h: 100};
  for (const [x,y] of [[280,170],[-260,210],[0,200],[340,0],[110,0],[105,80]]) {
    const target = {x, y, w: 115, h: 85};
    for (const s of "nesw") for (const t of "nesw") {
      const start = anchorPoint(source,s,.25), end = anchorPoint(target,t,.7);
      const path = orthogonalPoints(start, end, source, target);
      assert.ok((path[1].x-start.x)*start.normal.x + (path[1].y-start.y)*start.normal.y > 0);
      assert.ok((path.at(-2).x-end.x)*end.normal.x + (path.at(-2).y-end.y)*end.normal.y > 0);
      for (let i = 1; i < path.length; i++) {
        const a=path[i-1], b=path[i];
        assert.ok(a.x === b.x || a.y === b.y);
        for (const box of [source, target]) {
          assert.ok(!rectsIntersect({ x:Math.min(a.x,b.x), y:Math.min(a.y,b.y), w:Math.abs(a.x-b.x), h:Math.abs(a.y-b.y) },box), JSON.stringify({source,target,s,t,path}));
        }
      }
    }
  }
});

test("branch moves follow arrows once through cycles and clean up only movable direct children", () => {
  const board = state.board = emptyBoard();
  const add = (id, x, y, attrs = {}) => {
    const node = newNode({id, x, y, w: 80, h: 50, ...attrs});
    board.nodes.push(node);
    return node;
  };
  const root = add("r", 100, 100);
  const left = add("a", -100, 230), right = add("b", 290, 330);
  const desc = add("c", 530, 350), locked = add("d", 110, 200, {locked: true});
  const bound = add("e", 300, 200, {axisBinding: {axisId: "axis"}});
  const obstacle = add("f", 12, 188);
  const hidden = add("hidden", 800, 300, {hidden: true});
  const link = (from,to,dir="forward") => board.edges.push({...newEdge(from,to,"s","s"), direction:dir});
  link("r","a"); link("b","r","backward"); link("a","c"); link("b","c");
  link("c","r"); link("r","d"); link("r","e"); link("r","a"); link("f","r");
  link("a", "hidden"); board.edges.at(-1).hidden = true;
  assert.deepEqual(new Set(movableBranch("r").map(n => n.id)),new Set(["r","a","b","c","hidden"]));
  board.settings.gridSnap = true;
  const original = board.nodes.map(n => [n.x,n.y]);
  const history = historyEntries().length;
  assert.equal(cleanChildren(root.id), 2);
  assert.equal(left.y,right.y);
  assert.ok(left.x < right.x);
  for (const item of [root,desc,locked,bound,obstacle,hidden]) {
    assert.deepEqual([item.x,item.y],original[board.nodes.indexOf(item)]);
    for (const child of [left,right]) assert.ok(!rectsIntersect(item,child));
  }
  assert.ok(!rectsIntersect(left,right));
  assert.equal(cleanChildren(root.id),0);
  assert.equal(historyEntries().length,history+1);
  const cleaned = board.nodes.map(n => [n.x,n.y]);
  undo(); assert.deepEqual(state.board.nodes.map(n => [n.x,n.y]), original);
  redo(); assert.deepEqual(state.board.nodes.map(n => [n.x,n.y]), cleaned);
});
