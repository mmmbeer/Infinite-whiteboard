"""Check the same graduation on the edge and movable rulers during canvas interactions."""
import functools
import http.server
import os
import threading
from pathlib import Path

from playwright.sync_api import expect, sync_playwright
from canvas_gestures import Handler, point
from timelines_and_trees import board


def aligned(page, direction):
    page.evaluate("() => new Promise(requestAnimationFrame)")
    result = page.evaluate("""direction => {
      const positions = root => new Map([...document.querySelectorAll(root + " .major")]
        .map(tick => [tick.textContent, tick.getBoundingClientRect()[direction]]));
      const pinned = positions("#canvas-ruler"), movable = positions(".timeline-ruler");
      const pairs = [...movable].filter(([label]) => pinned.has(label));
      return {count: pairs.length, error: Math.max(...pairs.map(([label, p]) => Math.abs(p - pinned.get(label))))};
    }""", direction)
    assert result["count"] >= 2 and result["error"] < 0.1, result


def configure(page, orientation="x", preset="number"):
    page.get_by_role("button", name="Canvas ruler settings", exact=True).click()
    panel = page.locator("#inspector .board-inspector")
    expect(page.get_by_role("dialog")).to_have_count(0)
    panel.get_by_label("Orientation").select_option(orientation)
    panel.get_by_label("Scale preset").select_option(preset)
    if preset == "number":
        panel.get_by_role("button", name="Set anchor at view center").click()
        spacing = panel.get_by_label("Board px per unit")
        spacing.fill("0")
        spacing.press("Tab")
        assert not spacing.evaluate("el => el.validity.valid")
        assert board(page)["settings"]["ruler"]["spacing"] > 0
        spacing.fill("12")
        panel.get_by_label("Value at anchor").fill("-100")
    panel.get_by_role("button", name="Close board settings").click()
    expect(panel).to_have_count(0)


def exercise(page, url):
    page.goto(url)
    page.locator("[data-tutorial-skip]").click()
    pinned = page.locator("#canvas-ruler")
    expect(pinned).to_be_visible()
    configure(page)
    page.mouse.dblclick(270, 246)
    page.get_by_role("button", name="Timeline ruler", exact=False).click()
    obj = page.locator(".timeline-ruler")
    expect(obj).to_be_visible()
    aligned(page, "x")
    first = obj.locator(".major").first.inner_text()
    x, y = point(obj.locator(".axis-label"))
    page.mouse.move(x, y)
    page.mouse.down()
    page.mouse.move(x + 195, y + 63, steps=8)
    expect(obj.locator(".major").first).not_to_have_text(first)
    aligned(page, "x")  # While held, before the move is committed.
    page.mouse.up()
    before = pinned.bounding_box()
    page.mouse.move(560, 570)
    page.mouse.down(button="right")
    page.mouse.move(420, 520, steps=5)
    page.mouse.up(button="right")
    assert pinned.bounding_box() == before
    aligned(page, "x")
    page.get_by_role("button", name="Zoom in", exact=True).click()
    aligned(page, "x")
    configure(page, "y", "weeks")
    expect(obj).to_have_attribute("data-direction", "y")
    aligned(page, "y")
    page.set_viewport_size({"width": 680, "height": 750})
    assert pinned.bounding_box()["height"] == page.locator("#viewport").bounding_box()["height"]
    aligned(page, "y")
    page.get_by_role("button", name="Canvas ruler settings", exact=True).click()
    page.get_by_label("Show canvas ruler").uncheck()
    page.get_by_role("button", name="Close board settings").click()
    expect(pinned).to_be_hidden()
    expect(obj.locator(".major").first).to_be_visible()
    page.keyboard.press("Control+z")
    expect(pinned).to_be_visible()
    page.evaluate("async () => (await import('/js/state.js')).flushBoardSave()")
    previous = board(page)["settings"]["ruler"]
    page.reload()
    expect(obj).to_be_visible()
    assert board(page)["settings"]["ruler"] == previous
    aligned(page, "y")


def drag_readout(page, direction, pinned):
    page.set_viewport_size({"width": 1280, "height": 900})
    page.evaluate("""async ([direction, visible]) => {
      const {state, newNode, commit, flushBoardSave} = await import('/js/state.js');
      const b = state.board;
      Object.assign(b.settings.ruler, {orientation:direction, visible, preset:'number', value:-40, anchor:20, spacing:10});
      Object.assign(b, {viewport:{x:120, y:80, zoom:1.25}, axes:[{id:'rule', mode:'ruler', label:'Measure',
        orientation:direction, length:500, x:50, y:50, color:'#91b5ff'}], groups:[], edges:[],
        nodes:[newNode({id:'card', title:'Measure me', x:144, y:150, w:180, h:100, rotation:17})]});
      commit('seed', false); await flushBoardSave();
    }""", [direction, pinned])
    page.reload()
    card = page.locator('.board-node[data-id="card"]')
    start = point(card.locator(".node-title"), .2)
    marks = page.locator(".ruler-readout:visible")
    page.mouse.move(*start)
    page.mouse.down()
    expect(marks).to_have_count(0)
    page.mouse.move(start[0] + 75, start[1] + 90, steps=6)
    expect(marks).to_have_count(2 if pinned else 1)
    center = point(card)[0 if direction == "x" else 1]
    node = board(page)["nodes"][0]
    world_center = node[direction] + node["w" if direction == "x" else "h"] / 2
    for mark in marks.all():
        assert abs(mark.bounding_box()[direction] - center) < .1
        assert abs(float(mark.inner_text()) - (-40 + (world_center - 20) / 10)) < .0051
    assert page.locator(".ruler-projection").is_visible() == pinned
    if pinned:
        # The pinned ruler still measures the card beyond the movable ruler's end.
        dx, dy = (460, 90) if direction == "x" else (75, 480)
        page.mouse.move(start[0] + dx, start[1] + dy, steps=5)
        expect(marks).to_have_count(1)
        expect(page.locator("#canvas-ruler .ruler-readout")).to_be_visible()
        page.keyboard.press("Escape")
    page.mouse.up()
    expect(marks).to_have_count(0)
    expect(page.locator(".ruler-projection")).to_be_hidden()
    if pinned:
        assert board(page)["nodes"][0]["x"] == 144
    page.keyboard.press("ArrowRight")
    expect(marks.first).to_be_visible()
    expect(marks).to_have_count(0)


if __name__ == "__main__":
    dist = Path(__file__).resolve().parents[2] / "dist"
    with http.server.ThreadingHTTPServer(("127.0.0.1", 0), functools.partial(Handler, directory=dist)) as server:
        threading.Thread(target=server.serve_forever, daemon=True).start()
        with sync_playwright() as pw:
            browser = pw.chromium.launch(executable_path=os.getenv("WHITEBOARD_CHROMIUM"))
            page = browser.new_page(viewport={"width": 1440, "height": 900})
            errors = []
            page.on("pageerror", lambda error: errors.append(str(error)))
            page.set_default_timeout(5000)
            exercise(page, f"http://127.0.0.1:{server.server_port}/app/")
            drag_readout(page, "x", True)
            drag_readout(page, "y", True)
            drag_readout(page, "y", False)
            assert not errors, errors
            browser.close()
