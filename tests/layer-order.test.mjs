import assert from "node:assert/strict";
import { test } from "node:test";
import { installBrowserStorage } from "./idb-stub.mjs";
import { syncLayerItems, stackRank } from "../js/layer-order.js";
import { addLayer, moveLayer, moveLayerItem, removeLayer } from "../js/layer-actions.js";
import { addNode, loadBoard, newNode, state, undo, redo } from "../js/state.js";
import { applyBoardBackup } from "../js/restore.js";

installBrowserStorage();

test("legacy boards keep native stacking and clean dangling or duplicate memberships", () => {
  const board = { axes: [{id:"a"}], groups: [{id:"child",parentId:"parent"},{id:"parent"}],
    edges:[{id:"path"}], nodes:[{id:"one"},{id:"two"}] };
  syncLayerItems(board);
  assert.deepEqual(board.layers[0].items, ["a","parent","child","path","one","two"]);
  board.layers = [{id:"back",name:"Base",items:["gone","two","two","a"]},{id:"front",name:"Notes",items:["a","one"]}];
  board.activeLayerId = "back";
  syncLayerItems(board);
  assert.deepEqual(board.layers[1].items, ["one"]);
  assert.deepEqual(new Set(board.layers.flatMap(layer => layer.items)), new Set(["a","parent","child","path","one","two"]));
  assert.ok(stackRank(board,"one") > stackRank(board,"two"));
});

test("layer changes preserve grouped objects through undo, removal, and backup merge", async () => {
  const board = await loadBoard();
  board.groups.push({id:"g",title:"Frame",x:0,y:0,w:320,h:220});
  board.nodes.push(newNode({id:"card",groupId:"g"}),newNode({id:"locked",locked:true}));
  syncLayerItems(board);
  const base = board.activeLayerId;
  addLayer("Overlay");
  const overlay = board.activeLayerId;
  addNode({id:"overlay-note"});
  assert.deepEqual(board.layers[1].items,["overlay-note"]);
  assert.equal(moveLayerItem("locked",overlay),false);
  assert.equal(moveLayerItem("card",overlay),true);
  assert.equal(board.nodes[0].groupId,"g");
  assert.equal(moveLayer(overlay,base,false),true);
  const beforeRemove = structuredClone(board.layers);
  removeLayer(base);
  assert.deepEqual(board.layers[0].items,beforeRemove.flatMap(layer=>layer.items));
  undo();
  assert.deepEqual(state.board.layers,beforeRemove);
  redo();
  assert.equal(state.board.layers.length,1);
  undo();
  const imported=structuredClone(state.board);
  await applyBoardBackup({board:imported,assets:[]}, "merge");
  const merged=state.board.layers.slice(2);
  assert.deepEqual(merged.map(l=>l.name),beforeRemove.map(l=>l.name));
  assert.deepEqual(merged.map(l=>l.items.length),beforeRemove.map(l=>l.items.length));
  assert.equal(new Set(state.board.layers.flatMap(l=>l.items)).size,8);
  assert.equal(new Set(state.board.layers.map(l=>l.id)).size,4);
});
