import assert from "node:assert/strict";
import { test } from "node:test";
import { initialRuler, normalizeRuler, rulerTicks, rulerValueLabel } from "../js/ruler-scale.js";
import { dayNumber } from "../js/timeline.js";
import { axisTicks } from "../js/axes.js";
import { normalizeBoard } from "../js/state.js";
import { installBrowserStorage } from "./idb-stub.mjs";

installBrowserStorage();
const major = (scale, start, end, zoom = 1) => rulerTicks(scale, start, end, zoom).filter(t => t.major);

test("a ruler moved along either axis samples the same coordinates at every zoom", () => {
  const scale = normalizeRuler({ preset: "number", spacing: 14, value: -100, anchor: 37 });
  for (const zoom of [.12, .5, 1, 2, 4]) {
    const pinned = major(scale, -1000, 1200, zoom);
    for (const start of [-320, 21, 73]) {
      const object = major(scale, start, start + 640, zoom);
      assert.deepEqual(object, pinned.filter(t => t.position >= start && t.position <= start + 640));
      for (const tick of object) assert.equal(tick.position, 37 + (Number(tick.label) + 100) * 14);
    }
  }
});

test("calendar presets respect Monday, leap days, month and year boundaries", () => {
  const scale = normalizeRuler({ preset: "weeks", date: "2024-02-26" });
  const labels = (s, a, b) => major(s, a, b).map(t => t.label);
  assert.deepEqual(labels(scale, 0, 224), ["2024-02-26", "2024-03-04", "2024-03-11"]);
  assert.deepEqual(labels({...scale, spacing: 112}, 224, 448), ["2024-02-28", "2024-02-29", "2024-03-01"]);
  const months = major({...scale, spacing: 4}, -200, 200);
  assert.equal(months.find(t => t.label === "2024-03").position - months.find(t => t.label === "2024-02").position, 29 * 4);
  assert.ok(labels({...scale, spacing: 0.4}, -200, 200).includes("2024"));
  assert.equal(rulerTicks(scale, 1e15, 1e15 + 3000, 1).length, 0);
});

test("legacy scales calibrate once and preserve custom axes, bindings and visibility", () => {
  for (const mode of ["number", "date", "eras"]) {
    const axis = {id:"a", mode, orientation:"y", x:40, y:220, length:960, min:-20, max:100,
      startDate:"2024-02-25", endDate:"2024-03-05", eras:["One", "Two", "Three"]};
    const skip = {...axis, id:"hidden", hidden:true, orientation:"x"};
    const board = normalizeBoard({axes:[skip, axis], nodes:[], settings:{}});
    const scale = board.settings.ruler;
    assert.equal(scale.orientation, "y");
    assert.equal(scale.anchor, 220);
    const intervals = mode === "number" ? 120 : mode === "eras" ? 2 : dayNumber(axis.endDate) - dayNumber(axis.startDate);
    assert.equal(scale.spacing, 960 / intervals);
    if (mode === "eras") assert.deepEqual(major(scale, 220, 1180).map(t => t.label), axis.eras);
    board.axes.shift();
    board.axes[0].y += 100;
    assert.deepEqual(normalizeBoard(structuredClone(board)).settings.ruler, scale);
  }
  assert.equal(initialRuler([]).preset, "weeks");
  const bad = normalizeRuler({ preset: "toString", spacing: 0, date:"2024-13-01" });
  assert.equal(bad.spacing, 16);
  assert.ok(Number.isFinite(dayNumber(bad.date)));
});

test("custom numeric tick positions follow their values when the range ends between steps", () => {
  const axis = {mode:"number", min:0, max:10, step:3};
  assert.deepEqual(axisTicks(axis).map(tick => tick.ratio), [0, .3, .6, .9, 1]);
});

test("the center readout interpolates calibrated numeric values and calendar dates between ticks", () => {
  const scale = normalizeRuler({preset:"number", anchor:-80, value:-2, spacing:4, date:"2024-02-28"});
  assert.equal(rulerValueLabel(scale, -71, 1.25), "0.25");
  assert.equal(rulerValueLabel(scale, -85, .12), "-3.25");
  for (const preset of ["days", "weeks", "months", "years"]) {
    assert.equal(rulerValueLabel({...scale, preset}, -76, 1), "2024-02-29");
    assert.equal(rulerValueLabel({...scale, preset}, -72, 1), "2024-03-01");
    assert.equal(rulerValueLabel({...scale, preset}, 1e15, 1), "After 9999-12-31");
  }
  const eras = {...scale, preset:"eras", stages:["Design", "Build"]};
  assert.equal(rulerValueLabel(eras, -77, 1), "Build");
  assert.equal(rulerValueLabel(eras, -75, 1), "After Build");
  assert.equal(rulerValueLabel(eras, -90, 1), "Before Design");
});
