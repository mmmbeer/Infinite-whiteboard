import { assetDb } from "./database.js";
import { commit, newNode, snapshot, state } from "./state.js";
import { fileBase, uid } from "./utils.js";
import { toast } from "./ui.js";

async function imageDimensions(file) {
  const url = URL.createObjectURL(file);
  try {
    const image = new Image();
    await new Promise((resolve, reject) => { image.onload = resolve; image.onerror = reject; image.src = url; });
    const ratio = image.naturalWidth / image.naturalHeight;
    const width = Math.min(380, Math.max(200, image.naturalWidth));
    return { w: width, h: Math.max(120, Math.min(360, width / ratio + 32)) };
  } finally { URL.revokeObjectURL(url); }
}

export async function importFiles(files, point, { announce = true } = {}) {
  const accepted = [...files].filter((file) => file.type.startsWith("image/") || /\.(txt|md|markdown)$/i.test(file.name));
  if (!accepted.length) {
    if (announce) toast("Nothing imported", "Use an image, .txt, .md, or .markdown file.", "error");
    return 0;
  }
  const board = state.board;
  const nodes = [];
  const saved = [];
  try {
    for (const file of accepted) {
      const offset = nodes.length * 28;
      const place = { x: point.x + offset, y: point.y + offset };
      if (file.type.startsWith("image/")) {
        const name = file.name || `Screenshot.${file.type.split("/")[1]}`;
        const size = await imageDimensions(file);
        const id = uid("asset");
        await assetDb.put({ id, boardId: board.id, name, type: file.type, size: file.size, blob: file, createdAt: Date.now() });
        saved.push(id);
        nodes.push(newNode({ type: "image", title: fileBase(name), description: name, assetId: id, ...place, ...size }));
      } else {
        nodes.push(newNode({ type: /\.(md|markdown)$/i.test(file.name) ? "markdown" : "text", title: fileBase(file.name), content: await file.text(), description: file.name, ...place, w: 300, h: 180 }));
      }
    }
    if (state.board !== board) throw new Error("The board changed during import. Try again on the intended board.");
  } catch (error) {
    await Promise.all(saved.map((id) => assetDb.delete(id)));
    if (!announce) throw error;
    toast("Import failed", error.message, "error");
    return 0;
  }
  snapshot();
  board.nodes.push(...nodes);
  state.selected = new Set(nodes.map((node) => node.id));
  state.selectedEdge = null;
  commit("import", false);
  if (announce) toast("Added to board", `${nodes.length} ${nodes.length === 1 ? "asset" : "assets"} placed at the drop point.`);
  return nodes.length;
}
