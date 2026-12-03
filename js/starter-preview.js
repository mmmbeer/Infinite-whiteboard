import { boundsOf } from "./utils.js";

// Draw a schematic from the starter itself, including locally saved selections.
export function drawStarterPreview(canvas, board) {
  const ctx = canvas.getContext("2d");
  const width = 240, height = 90;
  canvas.width = width * 2;
  canvas.height = height * 2;
  ctx.scale(2, 2);
  ctx.lineCap = "round";
  const axes = board.axes.map(axis => ({ ...axis, w: axis.orientation === "x" ? axis.length : 1,
    h: axis.orientation === "y" ? axis.length : 1 }));
  const bounds = boundsOf([...board.nodes, ...board.groups, ...axes]);
  const scale = Math.min((width - 38) / Math.max(1, bounds.w), (height - 18) / Math.max(1, bounds.h));
  ctx.translate((width - bounds.w * scale) / 2, (height - bounds.h * scale) / 2);
  ctx.scale(scale, scale);
  ctx.translate(-bounds.x, -bounds.y);
  function line(x1, y1, x2, y2, color, weight) {
    ctx.strokeStyle = color;
    ctx.lineWidth = weight / scale;
    ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.stroke();
  }
  for (const group of board.groups) {
    ctx.fillStyle = group.color || "#cbd2d0";
    ctx.globalAlpha = .15;
    ctx.fillRect(group.x, group.y, group.w, group.h);
    ctx.globalAlpha = 1;
    ctx.strokeStyle = ctx.fillStyle;
    ctx.lineWidth = 1 / scale;
    ctx.strokeRect(group.x, group.y, group.w, group.h);
  }
  for (const axis of axes) {
    const { x, y, w, h, color } = axis;
    line(x, y, x + w, y + h, color, 1.5);
    for (let i = 0; i <= 10; i++) {
      const tx = x + w*i/10, ty = y + h*i/10;
      line(tx, ty, tx + (w === 1 ? 4/scale : 0), ty + (h === 1 ? 4/scale : 0), color, 1);
    }
  }
  const nodes = new Map(board.nodes.map(node => [node.id, node]));
  for (const edge of board.edges) {
    const from = nodes.get(edge.from), to = nodes.get(edge.to);
    if (from && to) line(from.x + from.w/2, from.y + from.h/2, to.x + to.w/2, to.y + to.h/2, edge.color || "#cbd2d0", 1.4);
  }
  for (const node of board.nodes) {
    const { x, y, w, h } = node;
    ctx.save();
    ctx.translate(x + w/2, y + h/2);
    ctx.rotate((node.rotation || 0) * Math.PI / 180);
    ctx.translate(-w/2, -h/2);
    ctx.fillStyle = "#303936"; ctx.fillRect(0, 0, w, h);
    ctx.strokeStyle = node.color || "#cbd2d0"; ctx.lineWidth = 1/scale;
    ctx.strokeRect(0, 0, w, h);
    ctx.fillStyle = ctx.strokeStyle; ctx.fillRect(0, 0, w, h * .24);
    line(w*.12, h*.52, w*.77, h*.52, "#cbd2d0", 1);
    line(w*.12, h*.72, w*.53, h*.72, "#87948e", 1);
    ctx.restore();
  }
}
