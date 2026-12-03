import assert from "node:assert/strict";
import test from "node:test";
import { crosses } from "../js/obstacle-routing.js";
import { anchorPoint, pathGeometry } from "../js/path-geometry.js";
import { routedLegs } from "../js/orthogonal.js";
import { validWaypoints } from "../js/waypoint-data.js";
import { edgeScene } from "../js/edge-scene.js";
import { emptyBoard, state, newNode } from "../js/state.js";

test("orthogonal paths clear multiple obstacles and visit pinned bends in order", () => {
  const source = { x:0, y:0, w:80, h:40 }, target = { x:650, y:0, w:80, h:40 };
  const start = anchorPoint(source, "e"), end = anchorPoint(target, "w");
  const boxes = [{ x:120, y:-120, w:80, h:180 }, { x:300, y:-50, w:60, h:220 }, { x:490, y:-140, w:45, h:180 }];
  const pins = [{x:241, y:90}, {x:430,y:-70}];
  for (const points of [[], pins]) {
    const legs = routedLegs(start, end, source, target, boxes, points);
    assert.equal(legs.length, points.length + 1);
    points.forEach((pin, i) => assert.deepEqual(legs[i].at(-1), pin));
    for (const leg of legs) {
      for (let i=1; i<leg.length; i++) {
        const a=leg[i-1], b=leg[i];
        assert.ok(a.x === b.x || a.y === b.y);
        assert.ok(![source,target,...boxes].some(box => crosses(a,b,box)));
      }
    }
  }
  for (const type of ["curved","straight","orthogonal"]) {
    const geometry = pathGeometry(start,end,type,source,target,boxes,pins);
    assert.equal(geometry.handles.length, 3);
    assert.ok(!geometry.d.includes("NaN"));
  }
});

test("moving, hiding and collapsing an obstacle updates its route", () => {
  globalThis.innerWidth = 800; globalThis.innerHeight = 600;
  const board = state.board = emptyBoard();
  const card = (id,x) => newNode({id,x,y:0,w:80,h:40});
  const obstacle = card("block", 180);
  board.nodes.push(card("start",0), obstacle, card("end",380));
  const edge = {from:"start",to:"end",fromAnchor:"e",toAnchor:"w",connectionType:"orthogonal"};
  const route = () => edgeScene(board).geometry(edge).d;
  const blocked = route();
  obstacle.y = 100;
  const clear = route();
  assert.notEqual(clear, blocked);
  obstacle.y = 0; obstacle.hidden = true;
  assert.equal(route(), clear);
  obstacle.hidden = false; obstacle.groupId = "frame";
  board.groups.push({id:"frame",collapsed:true});
  assert.equal(route(), clear);
  assert.deepEqual(validWaypoints([null, {x: Infinity, y:0}, {x:3,y:4}]), [{x:3,y:4}]);
});
