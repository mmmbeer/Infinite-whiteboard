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
  const response = await fetch(new URL("../examples/" + slug + ".json", import.meta.url), { cache: "no-cache" });
  if (!response.ok) throw new Error("The example could not be loaded. Reload the page to try again.");
  return buildExample(await response.json(), layout);
}

export function buildExample(topic, layout) {
  if (topic.kind === "field-notebook") return buildFieldNotebook(topic);
  if (topic.kind === "storyboard") return buildStoryboard(topic);
  if ((layout || topic.defaultLayout) !== "calendar") return buildHistoryChapters(topic);
  const board = emptyBoard(undefined, topic.title);
  board.settings.palette = topic.palette;
  board.settings.nodeStyle = "rail";
  const colors = paletteFor(board.settings).colors;
  const events = topic.chapters.flatMap(chapter => chapter.events);
  const lanes = [{ id: "chronology", name: "Chronology" }];
  const axis = newAxis({ x: 240, y: 144, length: Math.max(1500, events.length * 160), label: topic.period,
    mode: "date", startDate: events[0].date, endDate: events.at(-1).date, lanes }, board);
  axis.stackEvents = true;
  axis.compactRows = true;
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
  function binding(date) {
    return { axisId: axis.id, value: date, laneId: lanes[0].id };
  }

  for (const chapter of topic.chapters) {
    const x = position(chapter.start);
    const next = topic.chapters[topic.chapters.indexOf(chapter) + 1];
    const w = next ? Math.max(130, position(next.start) - x - 18) : 370;
    add({ type: "free-text", title: chapter.title, content: chapter.title, x: x - 150, y: 28,
      w: Math.min(570, w), h: 96, fontSize: 25, fontFamily: "Instrument Serif", color: "#f2ece0" });
    board.bookmarks.push({ id: uid("bookmark"), name: chapter.title, rulerPosition: x });
    for (const event of chapter.events) {
      const date = event.end ? event.date + " to " + event.end : event.date;
      const content = event.summary + "\n\n[Wikipedia source](" + markdownUrl(event.source) + ")";
      const node = add({ type: "markdown", title: event.title, content, description: date + " · " + event.summary,
        tags: [topic.lanes[event.lane]], category: chapter.title, color: colors[event.lane], nodeStyle: "paper", w: 260, h: 174,
        axisBinding: binding(event.date) });
      stops.push({ group: chapter.title, name: event.date + " · " + event.title, node });
      eventNodes.set(event.title, node);
      if (!eventNodes.has(event.date)) eventNodes.set(event.date, node);
      if (event.end) {
        add({ title: event.title, content: date, nodeStyle: "banner", w: 220, h: 42, color: colors[event.lane],
          axisBinding: { ...binding(event.date), endDate: event.end } });
      }
    }
  }
  for (const [from, to, label] of topic.connections) connect(eventNodes.get(from), eventNodes.get(to), label);

  reflowTimelines(board);
  // Place exhibits in the first clear space under their local events, independent of distant stacks.
  function shelfTop(left, width) {
    const neighbors = board.nodes.filter(node => node.x < left + width + 16 && node.x + node.w + 16 > left);
    return Math.max(axis.y + 52, ...neighbors.map(node => node.y + node.h)) + 30;
  }
  function openSlot(left, width, height, top) {
    const neighbors = board.nodes.filter(node => node.x < left + width + 12 && node.x + node.w + 12 > left);
    for (const node of neighbors.sort((a, b) => a.y - b.y)) {
      if (top + height + 20 <= node.y) break;
      top = Math.max(top, node.y + node.h + 20);
    }
    return top;
  }
  for (const image of topic.images) {
    const related = eventNodes.get(image.event || image.date);
    const assetId = uid("asset");
    assets.set(assetId, { name: image.file, url: mediaUrl(image.file) });
    const credit = image.credit + " · " + image.license;
    const opening = image.file === topic.overviewImage;
    const anchor = opening ? stops[0].node : related;
    const left = anchor.x;
    const top = openSlot(left, 260, 180, anchor.y + anchor.h + 24);
    const node = add({ type: "image", title: image.caption, description: image.caption + " " + credit + ". " + image.source,
      x: left, y: top, w: 260, h: 180, assetId, color: colors[4], category: "Archive images" });
    related.content += "\n\n[Image record and rights](" + markdownUrl(image.source) + ")";
    stops.push({ group: "Archive images", name: image.caption, node });
    if (opening && topic.routeStudy) {
      const study = topic.routeStudy;
      const note = add({ type: "markdown", title: study.title, content: study.summary + "\n\n[National Park Service](" + markdownUrl(study.source) + ")",
        x: left, y: openSlot(left, node.w, 144, top + node.h + 18), w: node.w, h: 144, color: colors[4], nodeStyle: "paper" });
      board.edges.push({ ...newEdge(node.id, note.id, "s", "n"), color: colors[4] });
      stops.push({ group: "Archive images", name: study.title, node: note });
    }
  }

  const width = 950;
  const firstX = axis.x - 130, lastX = axis.x + axis.length + 130 - width;
  // The workshop can occupy a low shelf beneath any chapter.
  const candidates = [firstX, lastX, ...board.nodes.map(node => node.x + node.w + 17)]
    .filter(x => x >= firstX && x <= lastX);
  const x = candidates.reduce((best, left) => shelfTop(left, width) < shelfTop(best, width) ? left : best);
  const y = shelfTop(x, width);
  const group = { id: uid("group"), title: "Source workshop", x, y, w: width, h: 244, padding: 20,
    manualSize: true, frameStyle: "outline", icon: "general-network", color: colors[4] };
  board.groups.push(group);
  const prompt = add({ type: "markdown", title: "Investigation", content: topic.activity, x: x + 20, y: y + 34,
    w: 310, h: 183, groupId: group.id, color: colors[4], icon: "general-info" });
  const evidence = add({ title: "Evidence note", content: "Record a date, a detail from a source, and its link here.",
    nodeStyle: "index", x: x + 354, y: y + 34, w: 240, h: 160, groupId: group.id, color: colors[1] });
  const claim = add({ type: "drawing", shape: "ellipse", title: "Your conclusion", content: "Your conclusion",
    x: x + 718, y: y + 58, w: 208, h: 100, groupId: group.id, color: colors[4] });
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
  return { board, assets, stops, calendar: true };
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
