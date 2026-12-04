const stage = document.querySelector("#demo");
const surface = stage.querySelector("canvas");
const cards = [...stage.querySelectorAll("[data-card]")];
const reset = document.querySelector("#reset-layout");
const hint = document.querySelector(".gesture");
const positions = new Map(cards.map((card) => [card, { x: 0, y: 0 }]));
let held = null;
let drag = null;
let skipClick = false;

function drawThread() {
  const rect = stage.getBoundingClientRect();
  if (!rect.width || !rect.height) return;
  const scale = Math.min(devicePixelRatio || 1, 2);
  const width = Math.round(rect.width * scale);
  const height = Math.round(rect.height * scale);
  if (surface.width !== width || surface.height !== height) {
    surface.width = width;
    surface.height = height;
  }
  const ctx = surface.getContext("2d");
  if (!ctx) return;
  ctx.setTransform(scale, 0, 0, scale, 0, 0);
  ctx.clearRect(0, 0, rect.width, rect.height);
  const pins = cards.map((card) => {
    const pin = card.querySelector(".pin").getBoundingClientRect();
    return { x: pin.left - rect.left + pin.width / 2, y: pin.top - rect.top + pin.height / 2 };
  });
  ctx.beginPath();
  for (let i = 1; i < pins.length; i++) {
    const a = pins[i - 1], b = pins[i];
    const bend = Math.max(22, Math.abs(b.x - a.x) * .48);
    ctx.moveTo(a.x, a.y);
    ctx.bezierCurveTo(a.x + bend, a.y, b.x - bend, b.y, b.x, b.y);
  }
  ctx.strokeStyle = "#ff927a";
  ctx.lineWidth = 1.8;
  ctx.stroke();
}

function move(card, dx, dy) {
  const frame = stage.getBoundingClientRect();
  const rect = card.getBoundingClientRect();
  const pos = positions.get(card);
  pos.x += Math.max(frame.left - rect.left + 4, Math.min(dx, frame.right - rect.right - 4));
  pos.y += Math.max(frame.top - rect.top + 4, Math.min(dy, frame.bottom - rect.bottom - 4));
  card.parentElement.style.transform = `translate(${pos.x}px, ${pos.y}px)`;
  reset.hidden = ![...positions.values()].some(({ x, y }) => Math.abs(x) + Math.abs(y) > 1);
  drawThread();
}

function pick(card) {
  held = card;
  cards.forEach((item) => item.setAttribute("aria-pressed", String(item === card)));
  hint.textContent = card ? "Tap the board to place the card" : "Drag a card";
}

hint.hidden = false;
for (const card of cards) {
  card.disabled = false;
  card.addEventListener("pointerdown", (event) => {
    if (event.button !== 0 || !event.isPrimary) return;
    skipClick = false;
    drag = { card, id: event.pointerId, x: event.clientX, y: event.clientY, moved: false };
    card.setPointerCapture(event.pointerId);
  });
  card.addEventListener("pointermove", (event) => {
    if (drag?.id !== event.pointerId || drag.card !== card) return;
    const dx = event.clientX - drag.x;
    const dy = event.clientY - drag.y;
    if (!drag.moved && Math.hypot(dx, dy) < 4) return;
    drag.moved = true;
    pick(null);
    card.parentElement.classList.add("dragging");
    move(card, dx, dy);
    drag.x = event.clientX;
    drag.y = event.clientY;
  });
  card.addEventListener("lostpointercapture", (event) => {
    if (drag?.id !== event.pointerId) return;
    skipClick = drag.moved;
    drag = null;
    card.parentElement.classList.remove("dragging");
  });
  card.addEventListener("click", (event) => {
    if (!skipClick || event.detail === 0) pick(held === card ? null : card);
    skipClick = false;
  });
  card.addEventListener("keydown", (event) => {
    const step = event.shiftKey ? 24 : 6;
    const delta = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] }[event.key];
    if (event.key === "Escape") pick(null);
    if (!delta) return;
    event.preventDefault();
    move(card, ...delta);
  });
}

stage.addEventListener("click", (event) => {
  if (!held || event.target.closest("[data-card]")) return;
  const rect = held.getBoundingClientRect();
  move(held, event.clientX - rect.left - rect.width / 2, event.clientY - rect.top - rect.height / 2);
  pick(null);
});

reset.addEventListener("click", () => {
  pick(null);
  for (const card of cards) {
    positions.set(card, { x: 0, y: 0 });
    card.parentElement.style.removeProperty("transform");
  }
  cards[0].focus({ preventScroll: true });
  reset.hidden = true;
  drawThread();
});

function resize() {
  for (const [card, pos] of positions) {
    if (pos.x || pos.y) move(card, 0, 0);
  }
  drawThread();
}
if ("ResizeObserver" in window) {
  const observer = new ResizeObserver(resize);
  observer.observe(stage);
  cards.forEach((card) => observer.observe(card));
} else window.addEventListener("resize", resize);
document.fonts.ready.then(resize);
pick(null);
drawThread();

const studies = [...document.querySelectorAll(".study-link")];
const preview = document.querySelector("#study-preview");
const caption = document.querySelector("#preview-caption");
const reducedMotion = matchMedia("(prefers-reduced-motion: reduce)");
let requested = studies[0];
async function previewStudy(link) {
  requested = link;
  if (link.classList.contains("current")) return;
  const next = new Image(1536, 1024);
  next.alt = link.dataset.alt;
  next.src = `./assets/screenshots/${link.dataset.image}.webp`;
  try { await next.decode(); } catch { return; }
  if (requested !== link || link.classList.contains("current")) return;
  preview.querySelector("img").replaceWith(next);
  preview.href = link.href;
  caption.textContent = link.dataset.caption;
  studies.forEach((item) => item.classList.toggle("current", item === link));
  if (!reducedMotion.matches) next.animate?.([{ opacity: .6 }, { opacity: 1 }], { duration: 180 });
}
studies.forEach((link) => {
  link.addEventListener("pointerenter", (event) => { if (event.pointerType !== "touch") previewStudy(link); });
  link.addEventListener("focus", () => previewStudy(link));
});
