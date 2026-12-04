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
  const chapterCards = new Map();
  const archive = new Map();
  let x = 0, y = 0, panelCount = 0;

  function imageFields(image) {
    if (!archive.has(image.file)) {
      const id = uid("asset");
      archive.set(image.file, id);
      assets.set(id, { name: image.file, url: new URL("../assets/history/" + image.file, import.meta.url).href });
    }
    return { type: "image", title: image.caption, description: image.caption + " " + image.credit + " · " + image.license + ". " + image.source,
      assetId: archive.get(image.file), nodeStyle: "classic", color: colors[4] };
  }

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
    if (++panelCount % 2) x += w + 56;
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

  const columnsAcross = Math.ceil(topic.chapters.length / 2);
  const overview = frame(topic.title, topic.summary, 4, "Overview");
  const plateWidth = columnsAcross === 2 ? 456 : cardW;
  const tileStep = (overview.w - 2 * inset - plateWidth - gap) / columnsAcross;
  const tileLeft = overview.x + inset + plateWidth + gap;
  const plate = topic.images.find(image => image.file === (topic.overviewImage || topic.hero));
  const image = card(overview, 0, 1, { ...imageFields(plate), w: plateWidth, h: 282 });
  stops.push({ group: "Overview", name: "Opening image · " + plate.caption, node: image });
  card(overview, 0, 1, { title: "Image record", w: plateWidth, y: image.y + image.h + 10, h: 128,
    content: plate.caption + "\n\n" + link(plate.credit + " · " + plate.license, plate.source) });
  let previous;
  topic.chapters.forEach((chapter, index) => {
    const row = Math.floor(index / columnsAcross);
    const column = row ? 2 * columnsAcross - 1 - index : index;
    const tile = card(overview, 0, 1, { title: chapter.title, color: colors[index],
      x: tileLeft + column * tileStep + 8, w: tileStep - 24,
      y: overview.y + headerH + row * (cardH + gap),
      content: "**" + date(chapter.start) + "**\n\n" + chapter.lead });
    chapterCards.set(tile.id, chapter.title);
    stops.push({ group: "Overview", name: "Chapter · " + chapter.title, node: tile });
    if (previous) {
      const down = index === columnsAcross;
      board.edges.push({ ...newEdge(previous.id, tile.id, down ? "s" : row ? "w" : "e", down ? "n" : row ? "e" : "w"),
        color: colors[index], connectionType: "straight" });
    }
    previous = tile;
  });
  if (topic.routeStudy) {
    const study = topic.routeStudy;
    const note = card(overview, 0, 1, { title: study.title,
      x: tileLeft + 8, y: overview.y + headerH + cardH + gap, w: tileStep - 24,
      content: study.summary + "\n\n" + link("National Park Service", study.source) });
    chapterCards.set(note.id, "Source workshop");
    stops.push({ group: "Overview", name: study.title, node: note });
  }
  x = 0; y = chapterH + 70; panelCount = 0;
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
        const node = card(group, index, columns, imageFields(image));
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
  const workshop = frame("Source workshop", topic.activity, 4, "Workshop");
  for (const [row, [from, to, label]] of topic.connections.entries()) {
    const pair = [eventsByKey.get(from), eventsByKey.get(to)].map((event, column) => {
      const node = card(workshop, 0, 1, { title: event.title, content: event.content, color: event.color,
        x: workshop.x + inset + column * (cardW + 170), y: workshop.y + headerH + row * (cardH + gap) });
      stops.push({ group: workshop.title, name: label + " · " + event.title, node });
      return node;
    });
    const study = topic.routeStudy;
    if (study && from === study.from && to === study.to) {
      study.routes.forEach((route, i) => {
        const via = card(workshop, 0, 1, { title: route, type: "drawing", shape: "rectangle", content: route,
          x: pair[0].x + cardW + 18, y: pair[0].y + 24 + 96 * i, w: 134, h: 58, color: colors[i] });
        const offset = i ? .73 : .27;
        board.edges.push({ ...newEdge(pair[0].id, via.id), fromOffset: offset, color: colors[i] },
          { ...newEdge(via.id, pair[1].id), toOffset: offset, color: colors[i] });
      });
    } else {
      board.edges.push({ ...newEdge(pair[0].id, pair[1].id), label, color: colors[row], connectionType: "straight" });
    }
  }
  const evidence = card(workshop, 0, 1, { title: "Evidence note", x: workshop.x + workshop.w - cardW - inset,
    content: "Choose one of the two connections. Record a detail from each source that supports or challenges the link." });
  const claim = card(workshop, 0, 1, { title: "Your interpretation", x: evidence.x, y: evidence.y + cardH + gap,
    content: "State your claim. Which date, detail or image would make you reconsider it?" });
  board.edges.push({ ...newEdge(evidence.id, claim.id, "s", "n"), color: colors[4] });
  stops.push({ group: workshop.title, name: evidence.title, node: evidence }, { group: workshop.title, name: claim.title, node: claim });
  board.activeLayerId = "chronology";
  board.layers = [{ id: "chronology", name: "Chapters", items: [] },
    { id: "images", name: "Archive images", items: board.nodes.filter(n => n.assetId).map(n => n.id) }];
  normalizeBoard(board);
  const zoom = Math.min(.95, Math.max(.78, (innerWidth - 100) / sections[0].bounds.w));
  board.viewport = { zoom, x: 30, y: 55 };
  return { board, assets, stops, sections, chapterCards };
}
