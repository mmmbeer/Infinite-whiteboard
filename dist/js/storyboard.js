import { emptyBoard, newNode, normalizeBoard } from "./state.js";
import { newAxis } from "./axes.js";
import { attachNodeToAxis } from "./axis-bindings.js";
import { initialRuler } from "./ruler-scale.js";
import { newEdge } from "./connections.js";
import { paletteFor } from "./appearance.js";
import { boundsOf, uid } from "./utils.js";

const link = (label, url) => "[" + label + "](" + url.replaceAll("_", "%5F").replaceAll("(", "%28").replaceAll(")", "%29") + ")";

export function buildStoryboard(topic) {
  const board = emptyBoard(undefined, topic.title);
  board.settings.palette = "fjord";
  board.settings.nodeStyle = "rail";
  const colors = paletteFor(board.settings).colors;
  const voices = [...new Set(topic.scenes.map(scene => scene.voice))];
  const eras = topic.scenes.map(scene => scene.stage);
  const axis = newAxis({ x: 260, y: 70, mode: "eras", label: "Reading order",
    eras, length: 466 * (eras.length - 1) }, board);
  board.axes.push(axis);
  board.settings.ruler = initialRuler([axis]);
  const assets = new Map(), stops = [], readings = [];
  function card(fields) {
    const node = newNode({ type: "markdown", w: 340, h: 210, ...fields });
    board.nodes.push(node);
    return node;
  }
  function connect(a, b, from = "e", to = "w", label = "") {
    board.edges.push({ ...newEdge(a.id, b.id, from, to), color: a.color, label });
  }

  const sceneNodes = new Map(), noteNodes = new Map();
  let previous;
  for (const scene of topic.scenes) {
    const color = colors[voices.indexOf(scene.voice) * 2];
    const node = card({ title: scene.title, y: 142, color, category: "Plot", tags: [scene.voice],
      content: "**" + scene.stage + " · " + scene.voice + "**\n\n" + scene.plot });
    attachNodeToAxis(node, axis, scene.stage);
    sceneNodes.set(scene.stage, node);
    stops.push({ group: "Reading order", name: scene.stage + " · " + scene.title, node });
    board.bookmarks.push({ id: uid("bookmark"), name: scene.stage, rulerPosition: node.x + node.w / 2 });
    const note = card({ title: scene.lens, y: 402, color, category: "Close reading",
      content: scene.reading + "\n\n" + link("Read the passage", scene.passage) });
    attachNodeToAxis(note, axis, scene.stage);
    noteNodes.set(scene.stage, note);
    readings.push({ group: "Close reading", name: scene.lens, node: note });
    connect(node, note, "s", "n");
    if (previous) connect(previous, node);
    previous = node;
  }
  for (const relation of topic.connections) {
    const a = noteNodes.get(relation.from), b = noteNodes.get(relation.to);
    board.edges.push({ ...newEdge(a.id, b.id, "s", "s"), label: relation.label, style: "dashed",
      color: colors[3], connectionType: "straight", waypoints: [a, b].map(n => ({ x: n.x + n.w / 2, y: n.y + n.h + 48 })) });
  }
  stops.push(...readings);
  const first = stops[0].node;
  const author = card({ title: "Mary Shelley on the story’s origin", x: first.x, y: 675, color: colors[5],
    content: topic.authorNote + "\n\n" + link("Read Shelley’s introduction", topic.introduction) });
  stops.push({ group: "Author and illustrations", name: author.title, node: author });
  let portraitY = author.y + author.h + 30;
  for (const art of topic.images) {
    const assetId = uid("asset");
    assets.set(assetId, { name: art.file, url: new URL("../assets/" + topic.assetFolder + "/" + art.file, import.meta.url).href });
    const scene = art.stage && sceneNodes.get(art.stage);
    const node = card({ type: "image", nodeStyle: "frameless", title: art.title, description: art.alt, assetId,
      x: scene ? scene.x : first.x, y: scene ? author.y : portraitY, w: 340, h: 320, color: colors[5] });
    const credit = card({ title: art.title + " · Image note", x: node.x, y: node.y + node.h + 18,
      h: 155, color: colors[5], content: art.caption + "\n\n" + link(art.credit + " · Public domain", art.source) });
    if (!scene) portraitY = credit.y + credit.h + 30;
    stops.push({ group: "Author and illustrations", name: art.title, node });
  }
  const activity = card({ title: "Two promises", x: previous.x, y: author.y, color: colors[5],
    content: topic.activity, category: "Reader’s notebook" });
  stops.push({ group: "Reader’s notebook", name: activity.title, node: activity });
  const evidence = card({ title: "Passage and claim", x: activity.x, y: activity.y + activity.h + 32, color: colors[3],
    content: "Which promise?\n\nPassage and chapter:\n\nWho bears the cost?", category: "Reader’s notebook" });
  const notebook = { id: uid("group"), title: "Reader’s notebook", frameStyle: "outline",
    color: colors[5], padding: 24, ...boundsOf([activity, evidence], 24) };
  activity.groupId = evidence.groupId = notebook.id;
  board.groups.push(notebook);
  board.viewport = { zoom: .9, x: 55 - first.x * .9, y: 80 - axis.y * .9 };
  normalizeBoard(board);
  return { board, assets, stops };
}
