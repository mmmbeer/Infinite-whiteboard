import assert from "node:assert/strict";
import { installBrowserStorage } from "./idb-stub.mjs";
import { loadBoard, newNode, state } from "../js/state.js";
import { assetDb } from "../js/database.js";
import { createBoardArchive } from "../js/exporter.js";
import { readBoardBackup, applyBoardBackup } from "../js/restore.js";
import { makeZip, readZip } from "../js/zip.js";

installBrowserStorage();
const board = await loadBoard();
board.groups.push({ id: "secret", hidden: true }, { id: "inner", parentId: "secret" }, { id: "folded", collapsed: true });
board.axes.push({ id: "timeline", hidden: true });
board.nodes.push(
  newNode({ id: "visible", axisBinding: { axisId: "timeline", value: "Now" } }),
  newNode({ id: "private", hidden: true, type: "image", assetId: "scan" }),
  newNode({ id: "nested", groupId: "inner", type: "image", assetId: "scan" }),
  newNode({ id: "folded-note", groupId: "folded" }),
  newNode({ id: "other" }),
);
board.edges.push({ id: "keep", from: "visible", to: "other" }, { id: "hide", hidden: true, from: "visible", to: "other" }, { id: "nested-path", from: "nested", to: "visible" });
const scan = new Blob(["original bytes"], { type: "image/png" });
await assetDb.put({ id: "scan", name: "scan.png", type: scan.type, blob: scan });
await assetDb.put({ id: "unrelated", name: "other.png", type: scan.type, blob: scan });

const full = await createBoardArchive(false, null);
const bundle = await readBoardBackup(full);
assert.deepEqual(bundle.missingAssets, []);
assert.deepEqual(bundle.board.nodes, board.nodes);
assert.deepEqual(bundle.board.edges.map((edge) => edge.id), ["keep", "hide", "nested-path"]);
assert.deepEqual(bundle.assets.map((asset) => asset.oldId), ["scan"]);
assert.equal(await bundle.assets[0].blob.text(), "original bytes");

const visible = await readBoardBackup(await createBoardArchive(true, null));
assert.deepEqual(visible.board.nodes.map((n) => n.id), ["visible", "other"]);
assert.deepEqual(visible.board.edges.map((e) => e.id), ["keep"]);
assert.deepEqual(visible.board.groups.map((g) => g.id), ["folded"]);
assert.equal(visible.board.axes.length, 0);
assert.equal(visible.board.nodes[0].axisBinding, null);
assert.equal(visible.assets.length, 0);
assert.equal(board.nodes[0].axisBinding.axisId, "timeline");

await applyBoardBackup(bundle, "new");
const privateCard = state.board.nodes.find((n) => n.id === "private");
assert.ok(privateCard.hidden);
assert.equal(await (await assetDb.get(privateCard.assetId)).blob.text(), "original bytes");
assert.equal(privateCard.assetId, state.board.nodes.find((n) => n.id === "nested").assetId);
assert.equal(state.board.groups.find((g) => g.id === "inner").parentId, "secret");
assert.equal(state.board.groups.find((g) => g.id === "folded").collapsed, true);
assert.equal(state.board.axes[0].hidden, true);
assert.equal(state.board.edges.find((e) => e.id === "hide").hidden, true);

const manifest = (await readZip(full)).get("board.json");
const incomplete = await makeZip([{ name: "board.json", data: manifest }]);
assert.deepEqual((await readBoardBackup(incomplete)).missingAssets, ["scan"]);
assert.deepEqual((await readBoardBackup(new File([manifest], "board.json"))).missingAssets, ["scan"]);
await assetDb.delete(privateCard.assetId);
await assert.rejects(createBoardArchive(false, null), /Missing original asset/);
