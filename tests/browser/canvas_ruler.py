"""Check the same graduation on the edge and movable rulers during canvas interactions."""
import functools
import http.server
import os
import threading
from pathlib import Path

from playwright.sync_api import expect, sync_playwright
from canvas_gestures import start_blank_board, Handler, point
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
    page.get_by_label("Show timeline ruler").check()
    start_blank_board(page)
    pinned = page.locator("#canvas-ruler")
    expect(pinned).to_be_visible()
    configure(page)
    page.mouse.dblclick(270, 246)
    page.get_by_role("button", name="Timeline ruler", exact=False).click()
    obj = page.locator(".timeline-ruler")
    expect(obj).to_be_visible()
    aligned(page, "x")
    click = [int(v) for v in point(obj, .32)]
    page.mouse.click(*click, button="right")
    page.get_by_role("menuitem", name="Bookmark here").click()
    page.get_by_role("dialog", name="Bookmark timeline location").get_by_role("button", name="Save").click()
    for strip in [pinned, obj]:
        pin = strip.locator(".ruler-bookmark")
        expect(pin).to_be_visible()
        assert abs(point(pin)[0] - click[0]) < .1
    page.keyboard.press("Control+z")
    expect(obj.locator(".ruler-bookmark")).to_have_count(0)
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


def ruler_bookmark(page, direction):
    page.set_viewport_size({"width": 1200, "height": 860})
    configure(page, direction)
    ruler = page.locator("#canvas-ruler")
    menu = page.get_by_role("menu", name="Timeline ruler actions")
    panel = page.locator("#inspector .board-inspector")
    viewport = page.locator("#viewport")
    box = viewport.bounding_box()
    click = [int(v) for v in point(ruler, .22, .72)]
    along = 0 if direction == "x" else 1
    # A right drag pans from the ruler. A stationary right click opens just its own menu.
    page.mouse.move(*click)
    page.mouse.down(button="right")
    page.mouse.move(click[0] + 25, click[1] + 5, steps=4)
    page.mouse.up(button="right")
    expect(menu).to_have_count(0)
    view = board(page)["viewport"]
    position = (click[along] - box[direction] - view[direction]) / view["zoom"]

    def open_menu():
        page.mouse.click(*click, button="right")
        expect(menu).to_be_visible()
        expect(page.get_by_role("menu", name="Canvas actions")).to_have_count(0)

    open_menu()
    menu.get_by_role("menuitem", name="Bookmark here").click()
    dialog = page.get_by_role("dialog", name="Bookmark timeline location")
    dialog.get_by_role("button", name="Cancel").click()
    assert not board(page)["bookmarks"]
    open_menu()
    menu.get_by_role("menuitem", name="Bookmark here").click()
    dialog.get_by_label("Bookmark name").fill("Review <1>")
    dialog.get_by_role("button", name="Save").click()
    bookmark, = board(page)["bookmarks"]
    assert abs(bookmark["rulerPosition"] - position) < .001
    pin = ruler.locator(".ruler-bookmark")
    expect(pin).to_have_attribute("title", "Review <1>")
    assert abs(point(pin)[along] - click[along]) < .1
    page.evaluate("async () => (await import('/js/state.js')).flushBoardSave()")
    page.reload()
    expect(pin).to_be_visible()

    ruler.focus()
    ruler.press("Shift+F10")
    menu.get_by_role("menuitem", name="Edit ruler").click()
    expect(panel.locator(".board-ruler")).to_have_attribute("open", "")
    open_menu()
    menu.get_by_role("menuitem", name="Hide ruler").click()
    expect(ruler).to_be_hidden()
    expect(panel.get_by_label("Show canvas ruler")).not_to_be_checked()
    panel.get_by_role("button", name="Close board settings").click()
    page.get_by_role("button", name="Zoom in", exact=True).click()
    before = board(page)["viewport"]
    page.keyboard.press("b")
    page.get_by_role("button", name="Review <1> Timeline").click()
    after = board(page)["viewport"]
    across = "y" if direction == "x" else "x"
    assert after["zoom"] == before["zoom"] and abs(after[across] - before[across]) < .001
    extent = viewport.bounding_box()["width" if direction == "x" else "height"]
    assert abs(after[direction] + position * after["zoom"] - extent / 2) < .01
    page.get_by_role("button", name="Canvas ruler settings", exact=True).click()
    panel.get_by_label("Show canvas ruler").check()
    panel.get_by_role("button", name="Close board settings").click()
    expect(pin).to_be_visible()
    page.keyboard.press("b")
    page.get_by_role("button", name="Delete bookmark").click()
    page.get_by_role("button", name="Close", exact=True).click()
    expect(pin).to_have_count(0)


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
            ruler_bookmark(page, "x")
            ruler_bookmark(page, "y")
            drag_readout(page, "x", True)
            drag_readout(page, "y", True)
            drag_readout(page, "y", False)
            assert not errors, errors
            browser.close()
