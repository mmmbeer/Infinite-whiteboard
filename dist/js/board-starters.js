import { newAxis } from "./axes.js";
import { newEdge } from "./connections.js";
import { emptyBoard, newNode } from "./state.js";
import { initialRuler } from "./ruler-scale.js";
import { dayNumber, isoDate, reflowTimelines } from "./timeline.js";
import { paletteFor } from "./appearance.js";
import { uid } from "./utils.js";

export const boardStarters = [
  { id: "blank", name: "Blank board", detail: "An open canvas.", build: () => {} },
  { id: "project", name: "Project planner", detail: "Group tasks by status.", build: project },
  { id: "research", name: "Research map", detail: "Connect sources to a finding.", build: research },
  { id: "timeline", name: "Timeline", detail: "Schedule work and milestones by date.", build: timeline },
  { id: "story", name: "Story world", detail: "Link characters, places, and a conflict.", build: story },
  { id: "learning", name: "Skill tree", detail: "Map skills and their prerequisites.", build: learning },
];

// Construct native board items off-canvas so previews and canceled choices never edit a board.
export function buildStarter(starter) {
  const board = emptyBoard();
  const colors = paletteFor(board.settings).colors;
  function card(title, content, x, y, colorIndex) {
    const node = newNode({ title, content, x, y, w: 220, h: 110, color: colors[colorIndex] });
    board.nodes.push(node);
    return node;
  }
  function connect(from, to, label = "", fromAnchor = "e", toAnchor = "w") {
    board.edges.push({ ...newEdge(from.id, to.id, fromAnchor, toAnchor), color: colors[1], label });
  }
  starter.build(board, card, connect);
  return board;
}

function project(board, card) {
  const columns = [
    ["Backlog", 2, [["Define the scope", "List the deliverables and who needs them."], ["Estimate the work", "Break the deliverables into tasks."]]],
    ["In progress", 4, [["Build a first draft", "Choose one deliverable to work on first."]]],
    ["Done", 3, [["Agree on the goal", "Write the outcome your team agreed to."]]],
  ];
  columns.forEach(([title, colorIndex, tasks], column) => {
    const x = column * 318;
    const frame = { id: uid("group"), title, x, y: 0, w: 278, h: 326, manualSize: true,
      frameStyle: "rounded", color: paletteFor(board.settings).colors[colorIndex] };
    board.groups.push(frame);
    tasks.forEach(([name, content], row) => {
      card(name, content, x + 29, 40 + row * 140, colorIndex).groupId = frame.id;
    });
  });
}

function research(board, card, connect) {
  const question = card("Research question", "What question should the evidence answer?", 0, 112, 2);
  const interview = card("Interview notes", "Record a quote and who said it.", 338, 0, 7);
  const record = card("Primary source", "Add a document, link, or observation.", 338, 224, 7);
  const finding = card("Working finding", "State what the sources support and what is still uncertain.", 676, 112, 4);
  connect(question, interview); connect(question, record);
  connect(interview, finding); connect(record, finding);
}

function timeline(board, card) {
  const lanes = ["Work", "Milestones"].map(name => ({ id: uid("lane"), name }));
  const axis = newAxis({ label: "Production schedule", mode: "date", x: 0, y: 0, length: 1080, lanes }, board);
  axis.stackEvents = true;
  board.axes.push(axis);
  const start = dayNumber(axis.startDate);
  function event(title, content, lane, day, end) {
    const node = card(title, content, 0, 0, lane ? 4 : 7);
    node.axisBinding = { axisId: axis.id, laneId: lanes[lane].id, value: isoDate(start + day), snap: true };
    if (end !== undefined) node.axisBinding.endDate = isoDate(start + end);
  }
  event("Draft", "Prepare a draft for review.", 0, 1, 11);
  event("Revise", "Work through review notes.", 0, 14, 24);
  event("Review", "Collect feedback on the draft.", 1, 12);
  event("Release", "Share the finished work.", 1, 27);
  reflowTimelines(board);
  board.settings.ruler = initialRuler(board.axes, board.createdAt);
}

function story(board, card, connect) {
  const keeper = card("The lighthouse keeper", "Sends a signal from the abandoned tower every night.", 0, 0, 5);
  const courier = card("The courier", "Carries a letter addressed to the previous keeper.", 0, 230, 5);
  const tower = card("North Point", "A lighthouse cut off from the mainland at high tide.", 355, 115, 7);
  const conflict = card("The missing ship", "Its last log mentions a light on the wrong headland.", 710, 115, 0);
  connect(keeper, tower, "guards"); connect(courier, tower, "seeks"); connect(tower, conflict, "last sighting");
}

function learning(board, card, connect) {
  const root = card("Read a map", "Recognize the scale, symbols, and compass rose.", 295, 0, 4);
  const bearing = card("Take a bearing", "Find a direction from one landmark to another.", 65, 204, 3);
  const distance = card("Estimate distance", "Translate map units into ground distance.", 525, 204, 3);
  const navigate = card("Follow a bearing", "Use a compass to stay on course.", 0, 408, 2);
  const route = card("Plan a route", "Choose waypoints and measure each leg.", 465, 408, 2);
  for (const [parent, child] of [[root, bearing], [root, distance], [bearing, navigate], [bearing, route], [distance, route]]) {
    connect(parent, child, "", "s", "n");
  }
}
