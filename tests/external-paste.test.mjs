import assert from "node:assert/strict";
import { installBrowserStorage } from "./idb-stub.mjs";
import { addNode, loadBoard, state, undo } from "../js/state.js";
import { copySelection, pasteSelection, readPasteEvent } from "../js/clipboard.js";
import { assetDb } from "../js/database.js";

installBrowserStorage();
const system = {};
Object.defineProperty(globalThis, "navigator", { value: { clipboard: system } });
await loadBoard();
const original = addNode({ title: "Original" });
state.selected.add(original.id);
const formats = new Map();
function transfer(files = [], items = []) {
  return { files, items, getData: (type) => formats.get(type) || "", setData: (type, value) => formats.set(type, value) };
}
copySelection(transfer());
const point = { x: -470, y: 120 };
const paste = () => pasteSelection(null, readPasteEvent(transfer()), point);
assert.equal(await paste(), 1);
assert.equal(state.board.nodes.at(-1).title, "Original");

formats.set("text/plain", " Line one\nLine two ");
await paste();
let card = state.board.nodes.at(-1);
assert.equal(card.type, "text");
assert.equal(card.content, " Line one\nLine two ");
assert.equal(card.title, "Line one");
assert.deepEqual([card.x, card.y], [point.x, point.y]);
assert.deepEqual([...state.selected], [card.id]);

const address = "https://example.org/notes_(1)?id=2&view=all#anchor";
formats.set("text/plain", address);
await paste();
card = state.board.nodes.at(-1);
assert.equal(card.type, "link");
assert.equal(card.title, "example.org");
assert.equal(card.content, address);
formats.set("text/plain", "Project notes");
formats.set("text/uri-list", "# Source\r\n" + address);
await paste();
assert.equal(state.board.nodes.at(-1).title, "Project notes");
formats.delete("text/uri-list");
for (const text of ["javascript:void(0)", "See https://example.org", "{ordinary text}"]) {
  formats.set("text/plain", text);
  await paste();
  assert.equal(state.board.nodes.at(-1).type, "text");
}

globalThis.Image = class {
  naturalWidth = 640;
  naturalHeight = 480;
  set src(value) { queueMicrotask(() => this.onload()); }
};
const file = new File(["image bytes"], "screenshot.png", { type: "image/png" });
const imageItem = { kind: "file", type: file.type, getAsFile: () => file };
const itemData = readPasteEvent(transfer([], [imageItem]));
assert.equal(itemData.images[0], file);
const both = readPasteEvent(transfer([file], [imageItem]));
assert.equal(both.images.length, 1);
const before = state.board.nodes.length;
await pasteSelection(null, both, point);
card = state.board.nodes.at(-1);
assert.equal(card.type, "image");
assert.deepEqual([card.x, card.y], [point.x, point.y]);
assert.equal(await (await assetDb.get(card.assetId)).blob.text(), "image bytes");
assert.equal(state.board.nodes.length, before + 1);
assert.equal(undo(), true);
assert.equal(state.board.nodes.length, before);

system.read = async () => [{ types: ["image/png"], getType: async () => new Blob(["menu image"], { type: "image/png" }) }];
await pasteSelection(point);
card = state.board.nodes.at(-1);
assert.equal(card.title, "Screenshot");
assert.equal(await (await assetDb.get(card.assetId)).blob.text(), "menu image");
delete system.read;
system.readText = async () => "Fresh system clipboard";
await pasteSelection(point);
assert.equal(state.board.nodes.at(-1).content, "Fresh system clipboard");
system.readText = async () => "";
assert.equal(await pasteSelection(point), 0);
