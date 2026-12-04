import { createBoard, emptyBoard, newNode, normalizeBoard } from "./state.js";
import { newAxis } from "./axes.js";
import { newEdge } from "./connections.js";
import { initialRuler } from "./ruler-scale.js";
import { dateRatio, reflowTimelines } from "./timeline.js";
import { paletteFor } from "./appearance.js";
import { uid } from "./utils.js";

import { buildHistoryChapters } from "./history-chapters.js";
import { buildStoryboard } from "./storyboard.js";

import { buildFieldNotebook } from "./field-notebook.js";

const topics = new Set(["world-war-i", "world-war-ii", "apollo-11", "lewis-and-clark", "frankenstein", "lunar-notebook"]);
const mediaUrl = file => new URL("../assets/history/" + file, import.meta.url).href;
// Keep Markdown emphasis delimiters out of link destinations.
const markdownUrl = url => url.replaceAll("_", "%5F").replaceAll("(", "%28").replaceAll(")", "%29");

export async function loadExample(slug, layout) {
  if (!topics.has(slug)) throw new Error("Unknown example. Choose a board on the home page.");
  const response = await fetch(new URL("../examples/" + slug + ".json", import.meta.url));
  if (!response.ok) throw new Error("The example could not be loaded. Reload the page to try again.");
  return buildExample(await response.json(), layout);
}

export function buildExample(topic, layout) {
  if (topic.kind === "field-notebook") return buildFieldNotebook(topic);
  if (topic.kind === "storyboard") return buildStoryboard(topic);
  if (layout !== "calendar") return buildHistoryChapters(topic);
  const board = emptyBoard(undefined, topic.title);
  board.settings.palette = topic.palette;
  board.settings.nodeStyle = "rail";
  const colors = paletteFor(board.settings).colors;
  const events = topic.chapters.flatMap(chapter => chapter.events);
  const lanes = [...topic.lanes, "Date ranges"].map((name, i) => ({ id: "lane-" + i, name }));
  const axis = newAxis({ x: 240, y: 144, length: 6200, label: topic.period,
    mode: "date", startDate: events[0].date, endDate: events.at(-1).date, lanes }, board);
  axis.stackEvents = true;
  board.axes.push(axis);
  board.settings.ruler = initialRuler([axis]);
  const position = date => axis.x + dateRatio(axis, date) * axis.length;
  const assets = new Map();
  const stops = [];
  const eventNodes = new Map();

  function add(fields) {
    const node = newNode(fields);
    board.nodes.push(node);
    return node;
  }
  function connect(from, to, label) {
    board.edges.push({ ...newEdge(from.id, to.id, "s", "n"), label, color: colors[3], style: "dashed" });
  }
  function binding(date, lane) {
    return { axisId: axis.id, value: date, laneId: lanes[lane].id };
  }

  for (const chapter of topic.chapters) {
    const x = position(chapter.start);
    add({ type: "free-text", title: chapter.title, content: chapter.title, x: x - 150, y: 28,
      w: 670, h: 88, fontSize: 35, fontFamily: "Instrument Serif", color: "#f2ece0" });
    board.bookmarks.push({ id: uid("bookmark"), name: chapter.title, rulerPosition: x });
    for (const event of chapter.events) {
      const date = event.end ? event.date + " to " + event.end : event.date;
      const content = event.summary + "\n\n[Wikipedia source](" + markdownUrl(event.source) + ")";
      const node = add({ type: "markdown", title: event.title, content, description: date + " · " + event.summary,
        tags: [topic.lanes[event.lane]], category: chapter.title, color: colors[event.lane], w: 326, h: 210,
        axisBinding: binding(event.date, event.lane) });
      stops.push({ group: chapter.title, name: event.date + " · " + event.title, node });
      eventNodes.set(event.title, node);
      if (!eventNodes.has(event.date)) eventNodes.set(event.date, node);
      if (event.end) {
        add({ title: event.title, content: date, nodeStyle: "banner", w: 220, h: 90, color: colors[event.lane],
          axisBinding: { ...binding(event.date, lanes.length - 1), endDate: event.end } });
      }
    }
  }
  for (const [from, to, label] of topic.connections) connect(eventNodes.get(from), eventNodes.get(to), label);

  for (const image of topic.images) {
    const related = eventNodes.get(image.event || image.date);
    const assetId = uid("asset");
    assets.set(assetId, { name: image.file, url: mediaUrl(image.file) });
    const credit = image.credit + " · " + image.license;
    const node = add({ type: "image", title: image.caption, description: image.caption + " " + credit + ". " + image.source,
      w: 326, h: 232, assetId, axisBinding: { ...related.axisBinding }, color: colors[4], category: "Archive images" });
    related.content += "\n\n[Image record and rights](" + markdownUrl(image.source) + ")";
    stops.push({ group: "Archive images", name: image.caption, node });
  }

  reflowTimelines(board);
  const y = Math.max(...board.nodes.map(node => node.y + node.h)) + 110;
  const group = { id: uid("group"), title: "Source workshop", x: 58, y, w: 1090, h: 300, padding: 26,
    manualSize: true, frameStyle: "outline", icon: "general-network", color: colors[4] };
  board.groups.push(group);
  const prompt = add({ type: "markdown", title: "Investigation", content: topic.activity, x: 90, y: y + 50,
    w: 345, h: 198, groupId: group.id, color: colors[4], icon: "general-info" });
  const evidence = add({ title: "Evidence note", content: "Record a date, a detail from a source, and its link here.",
    nodeStyle: "index", x: 532, y: y + 50, w: 240, h: 160, groupId: group.id, color: colors[1] });
  const claim = add({ type: "drawing", shape: "ellipse", title: "Your conclusion", content: "Your conclusion",
    x: 880, y: y + 72, w: 225, h: 110, groupId: group.id, color: colors[4] });
  board.edges.push({ ...newEdge(evidence.id, claim.id), label: "supports", color: colors[4] });
  board.bookmarks.push({ id: uid("bookmark"), name: group.title, bounds: { x: group.x, y: y - 30, w: group.w, h: group.h + 50 } });
  stops.push({ group: group.title, name: "Investigation and evidence notes", node: prompt });
  const imageIds = board.nodes.filter(node => node.type === "image").map(node => node.id);
  board.layers = [{ id: "timeline", name: "Chronology", items: [] }, { id: "images", name: "Archive images", items: imageIds },
    { id: "workshop", name: "Source workshop", items: [group.id, board.edges.at(-1).id, prompt.id, evidence.id, claim.id] }];
  board.activeLayerId = "timeline";
  normalizeBoard(board);
  const first = stops[0].node;
  board.viewport = { zoom: .9, x: 70 - first.x * .9, y: 105 - first.y * .9 };
  return { board, assets, stops };
}

export async function copyExample(slug, layout) {
  const { board, assets } = await loadExample(slug, layout);
  const files = await Promise.all([...assets].map(async ([id, asset]) => {
    const response = await fetch(asset.url);
    if (!response.ok) throw new Error("An archive image could not be loaded. Reload to try again.");
    const blob = await response.blob();
    if (!blob.type.startsWith("image/")) throw new Error("The archive image is unavailable.");
    return { id, name: asset.name, type: blob.type, size: blob.size, blob, createdAt: Date.now() };
  }));
  return createBoard(board.title, board, files);
}
