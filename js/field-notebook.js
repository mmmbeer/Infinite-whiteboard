import { emptyBoard, newNode, normalizeBoard } from "./state.js";
import { newEdge } from "./connections.js";
import { uid } from "./utils.js";

export function buildFieldNotebook(topic) {
  const board = emptyBoard(undefined, topic.title);
  board.settings.palette = "fjord";
  board.settings.nodeStyle = "rail";
  const assets = new Map(), nodes = new Map(), stops = [];
  const annotations = [];
  for (const frame of topic.frames) {
    const { cards, ...bounds } = frame;
    const group = { ...bounds, id: uid("group"), manualSize: true, frameStyle: "outline", color: "#87b3ad" };
    board.groups.push(group);
    board.bookmarks.push({ id: uid("bookmark"), name: frame.title,
      bounds: { x: frame.x - 16, y: frame.y - 32, w: frame.w + 32, h: frame.h + 48 } });
    for (const { id, file, ...fields } of cards) {
      const node = newNode({ color: "#8ab7be", ...fields, x: frame.x + fields.x, y: frame.y + fields.y,
        groupId: group.id, category: frame.title });
      if (file) {
        node.assetId = uid("asset");
        node.nodeStyle = "frameless";
        assets.set(node.assetId, { name: file.split("/").at(-1), url: new URL("../assets/" + file, import.meta.url).href });
      }
      nodes.set(id, node);
      board.nodes.push(node);
      if (node.type === "drawing") annotations.push(node.id);
      else stops.push({ group: frame.title, name: node.title, node });
    }
  }
  for (const { from, to, fromAnchor, toAnchor, ...style } of topic.connections) {
    board.edges.push({ ...newEdge(nodes.get(from).id, nodes.get(to).id, fromAnchor, toAnchor), color: "#adcbc8", ...style });
  }
  board.layers = [{ id: "notebook", name: "Notebook", items: [] }, { id: "marks", name: "Plate annotations", items: annotations }];
  board.activeLayerId = "notebook";
  board.viewport = { x: 28, y: 80, zoom: Math.min(.92, Math.max(.45, (innerWidth - 90) / topic.frames[0].w)) };
  normalizeBoard(board);
  return { board, assets, stops };
}
