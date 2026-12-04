import { loadExample } from "./historical-boards.js";
import { state } from "./state.js";
import { renderNodes } from "./nodes.js";
import { renderGroups } from "./groups.js";
import { renderAxes } from "./axes.js";
import { renderEdges } from "./connections.js";
import { renderRulers } from "./rulers.js";
import { $, boundsOf, clamp } from "./utils.js";

export async function start() {
  const url = new URL(location.href);
  const { board, assets, stops, sections = [], chapterCards = new Map(), calendar = false } =
    await loadExample(url.searchParams.get("example"), url.searchParams.get("layout"));
  state.board = board;
  const surface = $("#surface"), extent = $("#extent"), world = $(".world"), select = $("#stop");
  const axes = $(".axes-layer");
  renderAxes(axes);
  renderGroups($(".groups-layer"));
  renderEdges($(".edges-layer"));
  renderNodes($(".nodes-layer"), null, assets);
  const bounds = boundsOf([...board.nodes, ...board.groups], 90);
  const nav = $("#chapter-nav");
  let zoom = surface.clientWidth < 500 ? .87 : 1;
  let sectionView = null;
  let offsetX = 0, offsetY = 0;
  const switchView = $("#switch-view");
  switchView.hidden = !sections.length && !calendar;
  switchView.textContent = calendar ? "Chapters" : "Date scale";
  switchView.onclick = () => {
    const stop = stops[Number(select.value)];
    url.searchParams.set("layout", calendar ? "chapters" : "calendar");
    if (stop) url.searchParams.set("item", stop.node.title);
    else url.searchParams.delete("item");
    location.assign(url);
  };
  function markSection(index) {
    for (const [i, button] of [...nav.children].entries()) {
      const current = index >= sections[i].first && index < (sections[i + 1]?.first ?? stops.length);
      button.setAttribute("aria-current", String(current));
    }
  }
  function openSection(section) {
    zoom = clamp(Math.min((surface.clientWidth - 24) / section.bounds.w, (surface.clientHeight - 18) / section.bounds.h), .83, 1.05);
    scale();
    jump(section.first, false);
    sectionView = section;
    if (surface.clientWidth < 590) return;
    surface.scrollTo((section.bounds.x - bounds.x) * zoom - 12, (section.bounds.y - bounds.y) * zoom - 10);
    ruler();
  }

  function ruler() {
    board.viewport = { zoom, x: offsetX - bounds.x * zoom - surface.scrollLeft, y: offsetY - bounds.y * zoom - surface.scrollTop };
    renderRulers(board, $("#canvas-ruler"), axes, surface);
  }
  function scale() {
    offsetX = Math.max(0, (surface.clientWidth - bounds.w * zoom) / 2);
    offsetY = Math.max(0, (surface.clientHeight - bounds.h * zoom) / 2);
    extent.style.marginLeft = offsetX + "px";
    extent.style.marginTop = offsetY + "px";
    extent.style.width = Math.ceil(bounds.w * zoom) + "px";
    extent.style.height = Math.ceil(bounds.h * zoom) + "px";
    world.style.setProperty("--inverse-zoom", 1 / zoom);
    world.style.transform = `scale(${zoom}) translate(${-bounds.x}px, ${-bounds.y}px)`;
    $("#smaller").disabled = zoom <= .35;
    $("#larger").disabled = zoom >= 1.8;
  }
  function changeZoom(factor) {
    sectionView = null;
    const cx = (surface.scrollLeft + surface.clientWidth / 2 - offsetX) / zoom;
    const cy = (surface.scrollTop + surface.clientHeight / 2 - offsetY) / zoom;
    zoom = clamp(zoom * factor, .35, 1.8);
    scale();
    surface.scrollTo(offsetX + cx * zoom - surface.clientWidth / 2, offsetY + cy * zoom - surface.clientHeight / 2);
    ruler();
  }
  function jump(index, resetZoom = true) {
    sectionView = null;
    markSection(index);
    if (resetZoom && (select.value === "all" || zoom < .35)) { zoom = surface.clientWidth < 500 ? .87 : 1; scale(); }
    const { node } = stops[index];
    select.value = String(index);
    $("#previous").disabled = index === 0;
    $("#next").disabled = index === stops.length - 1;
    const left = (node.x - bounds.x) * zoom - Math.max(12, (surface.clientWidth - node.w * zoom) / 2);
    const top = (node.y - bounds.y) * zoom - Math.max(12, (surface.clientHeight - node.h * zoom) / 2);
    surface.scrollTo(left, top);
    ruler();
  }
  function fit() {
    sectionView = null;
    markSection(-1);
    zoom = Math.min(surface.clientWidth / bounds.w, surface.clientHeight / bounds.h, 1);
    scale();
    surface.scrollTo(0, 0);
    select.value = "all";
    $("#previous").disabled = true;
    $("#next").disabled = false;
    ruler();
  }
  select.replaceChildren(new Option("Whole board", "all"));
  for (const [index, stop] of stops.entries()) {
    let group = select.lastElementChild;
    if (group?.label !== stop.group) {
      group = document.createElement("optgroup"); group.label = stop.group; select.append(group);
    }
    group.append(new Option(stop.name, String(index)));
  }
  for (const section of sections) {
    const button = document.createElement("button");
    button.type = "button"; button.textContent = section.name; button.title = section.title;
    button.setAttribute("aria-label", section.title);
    button.onclick = () => openSection(section);
    nav.append(button);
  }
  nav.hidden = !sections.length;
  for (const [id, title] of chapterCards) {
    const section = sections.find(entry => entry.title === title);
    const button = document.createElement("button");
    button.className = "open-chapter"; button.type = "button";
    button.textContent = title === "Source workshop" ? "Compare routes →" : "Open chapter →";
    button.setAttribute("aria-label", button.textContent.slice(0, -2) + ": " + title);
    button.onclick = () => openSection(section);
    world.querySelector(`.board-node[data-id="${CSS.escape(id)}"] .node-body`).append(button);
  }
  select.disabled = false;
  select.onchange = () => select.value === "all" ? fit() : jump(Number(select.value));
  $("#previous").onclick = () => jump(Number(select.value) - 1);
  $("#next").onclick = () => jump(select.value === "all" ? 0 : Number(select.value) + 1);
  $("#fit").disabled = false;
  $("#fit").onclick = fit;
  $("#smaller").onclick = () => changeZoom(1 / 1.25);
  $("#larger").onclick = () => changeZoom(1.25);
  surface.addEventListener("scroll", ruler, { passive: true });
  let viewWidth = surface.clientWidth;
  new ResizeObserver(() => {
    if (viewWidth === surface.clientWidth) return ruler();
    viewWidth = surface.clientWidth;
    if (sectionView) openSection(sectionView);
    else if (select.value === "all") fit();
    else jump(Number(select.value));
  }).observe(surface);

  let drag = null;
  surface.addEventListener("pointerdown", event => {
    if (event.pointerType === "touch" || event.button !== 0 || event.target.closest("a,button")) return;
    drag = { x: event.clientX, y: event.clientY, left: surface.scrollLeft, top: surface.scrollTop };
    surface.setPointerCapture(event.pointerId);
    surface.classList.add("dragging");
  });
  surface.addEventListener("pointermove", event => {
    if (drag) surface.scrollTo(drag.left + drag.x - event.clientX, drag.top + drag.y - event.clientY);
  });
  surface.addEventListener("lostpointercapture", () => { drag = null; surface.classList.remove("dragging"); });
  scale();
  const targetTitle = url.searchParams.get("item");
  const target = stops.findIndex(stop => stop.node.title === targetTitle && stop.group !== "Overview");
  if (target >= 0) jump(target);
  else if (sections.length) openSection(sections[0]);
  else {
    jump(0);
    if (calendar) {
      const first = stops[0].node;
      surface.scrollTo((first.x - bounds.x) * zoom - 18, (first.y - bounds.y) * zoom - 45);
      ruler();
    }
  }
  surface.setAttribute("aria-busy", "false");
  const status = $("#example-loading");
  status.classList.add("image-status");
  status.textContent = "Loading images…";
  const images = [...world.querySelectorAll(".node-image")];
  const results = await Promise.allSettled(images.map(image => image.decode()));
  status.hidden = true;
  if (results.some(result => result.status === "rejected")) {
    const error = $("#viewer-error");
    error.classList.add("image-status");
    error.querySelector("span").textContent = "Some images could not load.";
    error.hidden = false;
  }
}
