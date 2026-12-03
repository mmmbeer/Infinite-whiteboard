import assert from "node:assert/strict";
import { installBrowserStorage } from "./idb-stub.mjs";
import { loadBoard, newNode } from "../js/state.js";
import { renderNodes } from "../js/nodes.js";

class Element {
  children = [];
  dataset = {};
  style = { setProperty() {} };
  classList = { toggle() {} };
  innerHTML = "";
  append(child) { child.remove(); this.children.push(child); child.parent = this; }
  remove() { if (this.parent) this.parent.children = this.parent.children.filter((child) => child !== this); }
  querySelector() { return null; }
}

installBrowserStorage();
globalThis.document = { createElement: () => new Element() };
const board = await loadBoard();
const layer = new Element();
const group = { id: "frame" };
board.groups.push(group, { id: "child", parentId: group.id });
const note = newNode({ id: "note", title: "First draft", content: "Saved text", groupId: "child" });
board.nodes.push(note);
await renderNodes(layer);
const initial = layer.children[0].innerHTML;
assert.match(initial, /Saved text/);
assert.match(initial, /data-anchor="n"/);
for (const [item, property] of [[note, "hidden"], [group, "collapsed"]]) {
  item[property] = true;
  await renderNodes(layer);
  assert.equal(layer.children.length, 0);
  item[property] = false;
  await renderNodes(layer);
  assert.equal(layer.children[0].innerHTML, initial);
}
