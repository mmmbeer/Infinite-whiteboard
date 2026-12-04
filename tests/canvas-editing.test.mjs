import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import { installBrowserStorage } from "./idb-stub.mjs";
import { state, loadBoard, newNode, historyEntries, undo, redo, normalizeBoard } from "../js/state.js";
import { anchorPoint, nearestPort, controlPoints, linePatterns } from "../js/path-geometry.js";
import { createEdge, redirectEndpoint, renderEdges } from "../js/connections.js";
import { addLinkedChild } from "../js/linked-child.js";
import { selectAndDrag } from "../js/item-drag.js";
import { rectsIntersect } from "../js/utils.js";

installBrowserStorage();
await loadBoard();
const initial = structuredClone(state.board);
beforeEach(() => {
  state.board = structuredClone(initial);
  state.tool = "select";
  state.selected = new Set();
  state.selectedEdge = null;
  state.board.settings.snapEnabled = false;
  for (const [id, x, y] of [["a", 0, 0], ["b", 350, 0], ["c", 0, 400]]) {
    state.board.nodes.push(newNode({ id, x, y, w: 160, h: 100 }));
  }
});

test("ports project onto the perimeter of rotated cards and retain legacy midpoints", () => {
  const [node] = state.board.nodes;
  assert.deepEqual(anchorPoint(node, "e"), { x: 160, y: 50, normal: { x: 1, y: 0 } });
  node.rotation = 65;
  for (const side of ["n", "e", "s", "w"]) {
    const point = anchorPoint(node, side, .23);
    const target = nearestPort(node, { x: point.x + 5 * point.normal.x, y: point.y + 5 * point.normal.y });
    assert.equal(target.anchor, side);
    assert.equal(target.offset, .23);
    const [control] = controlPoints(point, anchorPoint(node, "s"));
    assert.ok((control.x - point.x) * point.normal.x + (control.y - point.y) * point.normal.y > 0);
  }
});

test("redirect either endpoint and retain styling, direction and offsets through history", () => {
  const edge = createEdge("a", "b");
  Object.assign(edge, { label: "Reference", style: "dash-dot", color: "#123456", direction: "both" });
  assert.ok(redirectEndpoint(edge, "to", { nodeId: "b", anchor: "n", offset: .2 }));
  assert.ok(redirectEndpoint(edge, "from", { nodeId: "c", anchor: "s", offset: .7 }));
  assert.equal(redirectEndpoint(edge, "from", { nodeId: "b", anchor: "w" }), false);
  state.board.nodes[0].locked = true;
  assert.equal(redirectEndpoint(edge, "to", { nodeId: "a", anchor: "w" }), false);
  const svg = {};
  for (const [style, dash] of Object.entries(linePatterns)) {
    edge.style = style;
    renderEdges(svg);
    assert.ok(svg.innerHTML.includes('stroke-dasharray="' + (dash.join(" ") || "none") + '"'));
    assert.match(svg.innerHTML, /--edge-color:#123456/);
  }
  const persisted = normalizeBoard(JSON.parse(JSON.stringify(state.board)));
  assert.deepEqual([persisted.edges[0].fromOffset, persisted.edges[0].toOffset], [.7, .2]);
  undo();
  assert.equal(state.board.edges[0].from, "a");
  redo();
  const restored = state.board.edges[0];
  assert.deepEqual([restored.from, restored.to, restored.label, restored.color, restored.direction], ["c", "b", "Reference", "#123456", "both"]);
  state.board.nodes[0].locked = false;
  assert.ok(createEdge("a", "b", "e", "n", .2));
  assert.equal(redirectEndpoint(restored, "from", { nodeId: "a", anchor: "e" }), false);
});

test("linked children inherit their frame, avoid siblings and undo together with their path", () => {
  state.board.groups.push({ id: "g", x: 0, y: 0, w: 600, h: 400 });
  const parent = state.board.nodes[0];
  Object.assign(parent, { groupId: "g", color: "#55aa99", rotation: 30 });
  state.board.settings.gridSnap = true;
  const child = addLinkedChild("a");
  const sibling = addLinkedChild("a");
  assert.ok(child.y > parent.y + parent.h);
  assert.ok(!rectsIntersect(child, sibling));
  assert.equal(Math.abs(child.x % state.board.settings.gridSize), 0);
  assert.deepEqual([child.groupId, child.color, ...state.selected], ["g", "#55aa99", sibling.id]);
  const edge = state.board.edges.at(-1);
  assert.deepEqual([edge.from, edge.to, edge.fromAnchor, edge.toAnchor], ["a", sibling.id, "s", "n"]);
  undo();
  assert.deepEqual([state.board.nodes.length, state.board.edges.length], [4, 1]);
  redo();
  assert.equal(state.board.edges.at(-1).to, state.board.nodes.at(-1).id);
  state.board.groups[0].locked = true;
  assert.equal(addLinkedChild("a"), null);
});

function gesture(node, { dx = 0, dy = 0, ctrlKey = false, shiftKey = false, header = false, cancel = false } = {}) {
  globalThis.document = new EventTarget();
  globalThis.window = new EventTarget();
  const targets = [];
  const canvas = {
    setRulerTarget(item) { targets.push(item?.id ?? null); },
    screenToWorld: (point) => point,
    beginLiveTransform() {}, finishLiveTransform() {}, queueLiveNodes() {}, queueLiveItem() {},
    cancelLongPress() {}, showGuides() {}, isGesturing: () => false, refreshSelection() {},
  };
  selectAndDrag({ target: { closest: selector => header && selector.includes(".node-bar") }, pointerId: 1, button: 0, ctrlKey, shiftKey, clientX: 10, clientY: 10, timeStamp: performance.now(), preventDefault() {} }, node, canvas);
  for (const type of ["pointermove", cancel ? "pointercancel" : "pointerup"]) {
    document.dispatchEvent(Object.assign(new Event(type), { pointerId: 1, ctrlKey, shiftKey, clientX: 10 + dx, clientY: 10 + dy }));
  }
  return targets;
}

test("pressing and dragging a selected card body preserves the set and its spacing", () => {
  const [a, b, c] = state.board.nodes;
  state.selected = new Set(["a", "b"]);
  const count = historyEntries().length;
  gesture(a);
  assert.deepEqual([...state.selected], ["a", "b"]);
  assert.deepEqual(gesture(b, { dx: 23, dy: -12 }), ["b", null]);
  assert.deepEqual([a.x, a.y, b.x, b.y, c.x, c.y], [23, -12, 373, -12, 0, 400]);
  assert.deepEqual([...state.selected], ["a", "b"]);
  assert.equal(historyEntries().length, count + 1);
  undo();
  assert.deepEqual(state.board.nodes.map(({ x, y }) => [x, y]), [[0, 0], [350, 0], [0, 400]]);
});

test("Multi tool and modifier taps toggle only after release and cancellation restores all cards", () => {
  const [a, b] = state.board.nodes;
  state.tool = "multi";
  gesture(a); gesture(b);
  assert.deepEqual(gesture(b, { dx: 24, dy: 30, cancel: true }), ["b", null]);
  assert.deepEqual([a.x, b.x, ...state.selected], [0, 350, "a", "b"]);
  gesture(b, { dx: 24, dy: 30 });
  assert.deepEqual([a.x, b.x, ...state.selected], [24, 374, "a", "b"]);
  gesture(a);
  assert.deepEqual([...state.selected], ["b"]);
  state.tool = "select";
  gesture(a, { ctrlKey: true });
  gesture(b, { ctrlKey: true });
  assert.deepEqual([...state.selected], ["a"]);
});

test("Ctrl drag bypasses automatic tick attachment without moving an unrelated selection", () => {
  state.board.axes.push({ id: "scale", mode: "number", orientation: "x", x: 0, y: 150, length: 500, min: 0, max: 5, step: 1 });
  state.selected.add("b");
  const [a, b] = state.board.nodes;
  gesture(a, { dx: 122, dy: 100, ctrlKey: true });
  assert.deepEqual([a.x, a.y, a.axisBinding, b.x, ...state.selected], [122, 100, null, 350, "a"]);
  undo();
  const restored = state.board.nodes[0];
  gesture(restored, { dx: 122, dy: 100, header: true });
  assert.equal(restored.axisBinding.axisId, "scale");
  assert.equal(restored.x, 120);
});

test("Shift drag holds the original cross-axis coordinate when the grid is enabled", () => {
  const [a] = state.board.nodes;
  Object.assign(a, { x: 11, y: 15 });
  Object.assign(state.board.settings, { snapEnabled: true, gridSnap: true, gridSize: 20 });
  gesture(a, { dx: 46, dy: 13, shiftKey: true });
  assert.deepEqual([a.x, a.y], [60, 15]);
  gesture(a, { dx: 11, dy: 51, shiftKey: true, ctrlKey: true });
  assert.deepEqual([a.x, a.y], [60, 66]);
});

test("standard anchors use a screen-space radius and allow free placement at every zoom", () => {
  const node = state.board.nodes[0];
  node.rotation = 37;
  for (const zoom of [.5, 1, 2]) {
    for (const standard of [0, .5, 1]) {
      const offset = standard + (standard === 1 ? -1 : 1) * 6 / (zoom * node.w);
      const near = anchorPoint(node, "n", offset);
      assert.equal(nearestPort(node, near, 8 / zoom).offset, standard);
      assert.ok(Math.abs(nearestPort(node, near, 0).offset - offset) <= .00051);
    }
    const outside = anchorPoint(node, "s", .5 + 12 / (zoom * node.w));
    assert.notEqual(nearestPort(node, outside, 8 / zoom).offset, .5);
  }
});
