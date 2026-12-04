import { loadExample } from "./historical-boards.js";
import { state } from "./state.js";
import { renderNodes } from "./nodes.js";
import { renderGroups } from "./groups.js";
import { renderAxes } from "./axes.js";
import { renderEdges } from "./connections.js";
import { renderRulers } from "./rulers.js";
import { $, boundsOf, clamp } from "./utils.js";

async function start() {
  const { board, assets, stops } = await loadExample(new URLSearchParams(location.search).get("example"));
  state.board = board;
  const surface = $("#surface"), extent = $("#extent"), world = $(".world"), select = $("#stop");
  const axes = $(".axes-layer");
  renderAxes(axes);
  renderGroups($(".groups-layer"));
  renderEdges($(".edges-layer"));
  renderNodes($(".nodes-layer"), null, assets);
  const bounds = boundsOf([...board.nodes, ...board.groups], 90);
  let zoom = surface.clientWidth < 500 ? .87 : 1;

  function ruler() {
    board.viewport = { zoom, x: -bounds.x * zoom - surface.scrollLeft, y: -bounds.y * zoom - surface.scrollTop };
    renderRulers(board, $("#canvas-ruler"), axes, surface);
  }
  function scale() {
    extent.style.width = Math.ceil(bounds.w * zoom) + "px";
    extent.style.height = Math.ceil(bounds.h * zoom) + "px";
    world.style.transform = `scale(${zoom}) translate(${-bounds.x}px, ${-bounds.y}px)`;
    $("#smaller").disabled = zoom <= .35;
    $("#larger").disabled = zoom >= 1.8;
  }
  function changeZoom(factor) {
    const cx = (surface.scrollLeft + surface.clientWidth / 2) / zoom;
    const cy = (surface.scrollTop + surface.clientHeight / 2) / zoom;
    zoom = clamp(zoom * factor, .35, 1.8);
    scale();
    surface.scrollTo(cx * zoom - surface.clientWidth / 2, cy * zoom - surface.clientHeight / 2);
    ruler();
  }
  function jump(index) {
    if (zoom < .35) { zoom = surface.clientWidth < 500 ? .87 : 1; scale(); }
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
    if (select.value === "all") fit();
    else jump(Number(select.value));
  }).observe(surface);

  let drag = null;
  surface.addEventListener("pointerdown", event => {
    if (event.pointerType === "touch" || event.button !== 0 || event.target.closest("a")) return;
    drag = { x: event.clientX, y: event.clientY, left: surface.scrollLeft, top: surface.scrollTop };
    surface.setPointerCapture(event.pointerId);
    surface.classList.add("dragging");
  });
  surface.addEventListener("pointermove", event => {
    if (drag) surface.scrollTo(drag.left + drag.x - event.clientX, drag.top + drag.y - event.clientY);
  });
  surface.addEventListener("lostpointercapture", () => { drag = null; surface.classList.remove("dragging"); });
  scale();
  jump(0);
}

start().catch(error => {
  const message = $("#viewer-error"); message.textContent = error.message; message.hidden = false;
});
