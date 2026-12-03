import { duplicatePath, newEdge } from "./connections.js";
import { getItem, isEffectivelyHidden, isEffectivelyLocked } from "./item-tree.js";
import { commit, newNode, snapshot, state } from "./state.js";

const string = { type: "string" }, number = { type: "number" };
const strings = { type: "array", items: string };
const object = (properties, required = []) => ({ type: "object", properties, required, additionalProperties: false });
const choice = values => ({ type: "string", enum: values });
const side = choice(["n", "s", "e", "w"]);
const common = { category: string, tags: strings, color: { type: "string", pattern: "^#[0-9a-fA-F]{6}$" } };
const cardFields = { title: string, content: string, description: string, ...common, x: number, y: number,
  w: { type: "number", minimum: 1 }, h: { type: "number", minimum: 1 } };
const operation = (op, fields, required) => object({ op: choice([op]), ...fields }, ["op", ...required]);
const operations = {
  create_card: operation("create_card", { ref: string, type: choice(["text", "markdown", "link"]), ...cardFields }, ["title"]),
  connect_cards: operation("connect_cards", { from: string, to: string, fromAnchor: side, toAnchor: side, label: string }, ["from","to"]),
  set_selection: operation("set_selection", { ids: strings }, ["ids"]),
  update_selection: operation("update_selection", { changes: object({ ...common, title: string, label: string, description: string, content: string }) }, ["changes"]),
};
export const batchSchema = object({ boardId: string, label: string, actions: { type: "array", minItems: 1,
  items: { oneOf: Object.values(operations) } } }, ["actions"]);

export function inspectBoard() {
  return structuredClone({ board: state.board, selection: [...state.selected], selectedEdge: state.selectedEdge });
}

function validate(value, schema, path) {
  if (schema.type === "object") {
    if (!value || typeof value !== "object" || Array.isArray(value)) throw Error(`${path} must be an object.`);
    for (const key of schema.required) if (!Object.hasOwn(value, key)) throw Error(`${path} needs ${key}.`);
    for (const [key,v] of Object.entries(value)) {
      if (!Object.hasOwn(schema.properties,key)) throw Error(`Unknown field ${path}.${key}.`);
      validate(v, schema.properties[key], path + "." + key);
    }
  } else if (schema.type === "array") {
    if (!Array.isArray(value) || value.length < (schema.minItems || 0)) throw Error(`Invalid list at ${path}.`);
    value.forEach((v,i) => {
      const item = schema.items.oneOf ? Object.hasOwn(operations, v?.op) && operations[v.op] : schema.items;
      if (!item) throw Error(`Unknown operation at ${path}[${i}].`);
      validate(v,item,`${path}[${i}]`);
    });
  } else if (typeof value !== schema.type || (schema.type === "number" && (!Number.isFinite(value) || value < (schema.minimum ?? -Infinity))) ||
      (schema.enum && !schema.enum.includes(value)) || (schema.pattern && !new RegExp(schema.pattern).test(value))) {
    throw Error(`Invalid value at ${path}.`);
  }
}

export function applyBatch(input, center = { x: 0, y: 0 }) {
  validate(input, batchSchema, "batch");
  const { board } = state;
  if (input.boardId !== undefined && input.boardId !== board.id) throw Error("The active board changed.");
  const nodes = new Map(board.nodes.map(n => [n.id,n]));
  const edgeIds = new Set(board.edges.map(e => e.id));
  const created = [], edges = [], refs = new Map(), patches = new Map();
  let selected = new Set(state.selected), selectedEdge = state.selectedEdge;
  const resolve = id => refs.get(id) || id;
  function lookup(id) {
    const item = nodes.get(id) || edges.find(e => e.id === id) || getItem(id);
    if (!item || isEffectivelyHidden(item)) throw Error(`Unknown or hidden item "${id}".`);
    return item;
  }
  function editable(item) {
    if (isEffectivelyLocked(item)) throw Error(`Item "${item.id}" is locked.`);
    return item;
  }
  for (const [index, action] of input.actions.entries()) {
    try {
      if (action.op === "create_card") {
        const { op, ref, ...fields } = action;
        if (ref !== undefined && (!ref || refs.has(ref) || getItem(ref) || nodes.has(ref))) throw Error("Use a unique nonempty card reference.");
        const node = newNode({ x: center.x + (created.length%3)*300, y: center.y + Math.floor(created.length/3)*190, ...structuredClone(fields) });
        created.push(node); nodes.set(node.id,node);
        if (ref) refs.set(ref,node.id);
      } else if (action.op === "connect_cards") {
        const from = resolve(action.from), to = resolve(action.to);
        if (!nodes.has(from) || !nodes.has(to) || from === to) throw Error("Connect two distinct cards.");
        editable(lookup(from)); editable(lookup(to));
        const edge = newEdge(from,to,action.fromAnchor,action.toAnchor);
        if (duplicatePath(edge,board.edges) || duplicatePath(edge,edges)) throw Error("This connection already exists.");
        edge.label = action.label || ""; edges.push(edge); edgeIds.add(edge.id);
      } else if (action.op === "set_selection") {
        const ids = [...new Set(action.ids.map(resolve))];
        ids.forEach(lookup);
        const edge = ids.find(id => edgeIds.has(id));
        if (edge && ids.length > 1) throw Error("Select a single connection or a set of board items.");
        selected = new Set(edge ? [] : ids); selectedEdge = edge || null;
      } else {
        const ids = selectedEdge ? [selectedEdge] : [...selected];
        if (!ids.length || !Object.keys(action.changes).length) throw Error("Select items and supply properties to change.");
        for (const id of ids) {
          const item = editable(lookup(id));
          for (const key of Object.keys(action.changes)) {
            const allowed = Object.hasOwn(common,key) || (nodes.has(id) && ["title","content","description"].includes(key))
              || (board.groups.includes(item) && ["title","description"].includes(key))
              || ((edgeIds.has(id) || board.axes.includes(item)) && key === "label");
            if (!allowed) throw Error(`"${key}" does not apply to "${id}".`);
          }
          patches.set(item, { ...patches.get(item), ...structuredClone(action.changes) });
        }
      }
    } catch (error) { throw Error(`Action ${index+1} (${action.op}): ${error.message}`); }
  }
  const reason = input.label?.trim() || "Agent edit";
  snapshot(reason, "", { selection: true });
  for (const node of created) board.nodes.push(node);
  for (const edge of edges) board.edges.push(edge);
  for (const [item,patch] of patches) Object.assign(item,patch);
  state.selected = selected; state.selectedEdge = selectedEdge;
  commit(reason, false);
  return { boardId: board.id, refs: Object.fromEntries(refs), createdCards: created.map(n => n.id),
    createdConnections: edges.map(e => e.id), selection: [...selected], selectedEdge };
}

export function installAgentTools(canvas) {
  const api = Object.freeze({ inspectBoard, schema: () => structuredClone(batchSchema), applyBatch(input) {
    if (canvas.cancelItemDrag || canvas.cancelDrawing || canvas.cancelPan || canvas.cancelMarquee ||
        canvas.selectionTransform.cancel || canvas.paths.cancel || canvas.paths.waypoints.cancel || canvas.cancelStretch) {
      throw Error("Finish the active canvas gesture before editing.");
    }
    const result = applyBatch(input, canvas.viewportCenter());
    canvas.refresh("agent-edit");
    return result;
  } });
  window.infiniteWhiteboard = api;
  const context = document.modelContext;
  if (context?.registerTool) {
    const tools = [
      { name: "inspect_board", description: "Read the active whiteboard, its cards and connections, and the current selection.",
        inputSchema: object({}), annotations: { readOnlyHint: true, untrustedContentHint: true }, execute: () => api.inspectBoard() },
      { name: "edit_board", description: "Apply an ordered batch as one undoable edit. Use create_card.ref to reference new cards in later actions. Coordinates are board pixels. update_selection changes the selected items.",
        inputSchema: batchSchema, execute: input => api.applyBatch(input) }
    ];
    for (const tool of tools) {
      Promise.resolve().then(() => context.registerTool(tool)).catch(error => console.warn("Browser tool registration failed", tool.name, error));
    }
  }
  return api;
}
