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
    modal = page.get_by_role("dialog", name="Canvas ruler")
    modal.get_by_label("Orientation").select_option(orientation)
    modal.get_by_label("Scale preset").select_option(preset)
    if preset == "number":
        modal.get_by_role("button", name="Set anchor at view center").click()
        modal.get_by_label("Board px per unit").fill("0")
        modal.get_by_role("button", name="Apply scale").click()
        expect(modal).to_be_visible()
        modal.get_by_label("Board px per unit").fill("12")
        modal.get_by_label("Value at anchor").fill("-100")
    modal.get_by_role("button", name="Apply scale").click()
    expect(modal).to_have_count(0)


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
    page.get_by_role("button", name="Apply scale").click()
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
            assert not errors, errors
            browser.close()
