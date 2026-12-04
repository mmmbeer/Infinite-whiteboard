import { emptyBoard, newNode, normalizeBoard } from "./state.js";
import { newEdge } from "./connections.js";
import { paletteFor } from "./appearance.js";
import { uid } from "./utils.js";

const cardW = 316, cardH = 202, gap = 16, inset = 24;
const headerH = 120, chapterH = headerH + 2 * cardH + gap + inset;
const formatDate = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
const date = iso => formatDate.format(new Date(iso + "T00:00:00Z"));
const link = (label, url) => "[" + label + "](" + url.replaceAll("_", "%5F").replaceAll("(", "%28").replaceAll(")", "%29") + ")";

export function buildHistoryChapters(topic) {
  const board = emptyBoard(undefined, topic.title);
  board.settings.palette = topic.palette;
  const colors = paletteFor(board.settings).colors;
  const stops = [], sections = [], assets = new Map(), eventsByKey = new Map();
  let x = 0, y = 0;

  function frame(title, subtitle, columns, shortTitle) {
    const w = inset * 2 + columns * (cardW + gap) - gap;
    const group = { id: uid("group"), title, x, y, w, h: chapterH, frameStyle: "outline",
      color: colors[sections.length % colors.length], manualSize: true, padding: inset };
    board.groups.push(group);
    const section = { title, name: shortTitle, first: stops.length, bounds: { x, y, w, h: chapterH } };
    sections.push(section);
    board.bookmarks.push({ id: uid("bookmark"), name: title, bounds: section.bounds });
    for (const [content, offset, size, family] of [[title, 13, 35, "Instrument Serif"], [subtitle, 65, 17, "DM Sans"]]) {
      board.nodes.push(newNode({ type: "free-text", title: content, content, x: x + inset, y: y + offset,
        w: w - inset * 2, h: 50, fontSize: size, fontFamily: family, color: "#eeeae0", groupId: group.id }));
    }
    if (sections.length % 2) x += w + 56;
    else { x = 0; y += chapterH + 70; }
    return group;
  }

  function card(group, index, columns, fields) {
    const node = newNode({ type: "markdown", nodeStyle: "paper", color: colors[0], groupId: group.id,
      category: group.title, x: group.x + inset + (index % columns) * (cardW + gap),
      y: group.y + headerH + Math.floor(index / columns) * (cardH + gap), w: cardW, h: cardH, ...fields });
    board.nodes.push(node);
    return node;
  }

  const remainingImages = new Set(topic.images);
  for (const chapter of topic.chapters) {
    const items = [];
    for (const event of chapter.events) {
      items.push({ event });
      for (const image of remainingImages) {
        if (image.date !== event.date || (image.event && image.event !== event.title)) continue;
        remainingImages.delete(image);
        items.push({ event, image });
      }
    }
    const columns = Math.ceil(items.length / 2);
    const first = chapter.events[0].date, last = chapter.events.at(-1).date;
    const shortTitle = first.slice(0, 4) === last.slice(0, 4) ? first.slice(0, 4) : first.slice(0, 4) + "–" + last.slice(0, 4);
    const group = frame(chapter.title, chapter.lead, columns, chapter.tab || shortTitle);
    items.forEach(({ event, image }, index) => {
      if (image) {
        const assetId = uid("asset");
        assets.set(assetId, { name: image.file, url: new URL("../assets/history/" + image.file, import.meta.url).href });
        const node = card(group, index, columns, { type: "image", title: image.caption, description: image.caption + " " + image.credit + " · " + image.license + ". " + image.source,
          nodeStyle: "classic", assetId, color: colors[4] });
        stops.push({ group: group.title, name: image.caption, node });
        eventsByKey.get(event.title).content += " · " + link("Image record", image.source);
        return;
      }
      const when = date(event.date) + (event.end ? " to " + date(event.end) : "");
      const node = card(group, index, columns, { title: event.title, color: colors[event.lane],
        content: "**" + when + "**\n\n" + event.summary + "\n\n" + link("Wikipedia", event.source),
        description: when + " · " + topic.lanes[event.lane], category: topic.lanes[event.lane] });
      stops.push({ group: group.title, name: when + " · " + event.title, node });
      eventsByKey.set(event.title, node);
      if (!eventsByKey.has(event.date)) eventsByKey.set(event.date, node);
    });
  }
  const workshop = frame("Source workshop", "Use dates, images and accounts from the chapters to build an argument.", 3, "Workshop");
  function workshopCard(index, title, content) {
    const node = card(workshop, index, 3, { title, content });
    stops.push({ group: workshop.title, name: title, node });
    return node;
  }
  workshopCard(0, "Investigation", topic.activity);
  for (const [i, [from, to, label]] of topic.connections.entries()) {
    const a = eventsByKey.get(from), b = eventsByKey.get(to);
    workshopCard(i + 1, label, a.title + "\n\n" + b.title + "\n\nWhich source explains the connection?");
  }
  const evidence = workshopCard(3, "Evidence note", "Choose a dated entry or a picture. Record one detail and its source.");
  const claim = workshopCard(4, "Your interpretation", "Explain what the evidence supports. What could change your reading?");
  board.edges.push({ ...newEdge(evidence.id, claim.id), label: "supports", color: colors[4] });
  workshopCard(5, "Read an image", topic.images[0].caption + "\n\n" + link("Open the image record", topic.images[0].source) + ". Who made the image, and when?");
  board.activeLayerId = "chronology";
  board.layers = [{ id: "chronology", name: "Chapters", items: [] },
    { id: "images", name: "Archive images", items: board.nodes.filter(n => n.assetId).map(n => n.id) }];
  normalizeBoard(board);
  const zoom = Math.min(.95, Math.max(.78, (innerWidth - 100) / sections[0].bounds.w));
  board.viewport = { zoom, x: 30, y: 55 };
  return { board, assets, stops, sections };
}
