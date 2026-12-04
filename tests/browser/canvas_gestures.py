"""Test real touch input and hit testing against the distribution build."""

import functools
import http.server
import os
import threading
from pathlib import Path

from playwright.sync_api import expect, sync_playwright


class Handler(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *args):
        pass


def start_blank_board(page):
    # Older distributions used by the benchmark go straight to the tour.
    create = page.get_by_role("button", name="Create board", exact=True)
    tour = page.locator("[data-tutorial-skip]")
    create.or_(tour).first.wait_for()
    if create.is_visible():
        create.click()
    tour.click()


def touch_drag(session, start, end, while_held=None):
    def dispatch(kind, point):
        touches = [{"id": 1, "x": point[0], "y": point[1]}] if point else []
        session.send("Input.dispatchTouchEvent", {"type": kind, "touchPoints": touches})

    dispatch("touchStart", start)
    for step in range(1, 7):
        dispatch("touchMove", [s + (e - s) * step / 6 for s, e in zip(start, end)])
    if while_held:
        while_held()
    dispatch("touchEnd", None)


def point(locator, x_fraction=.5, y_fraction=.5):
    box = locator.bounding_box()
    return [box["x"] + box["width"] * x_fraction, box["y"] + box["height"] * y_fraction]


def check(page, session, url):
    page.goto(url)
    page.get_by_label("Show timeline ruler").check()
    start_blank_board(page)
    page.evaluate("""async () => {
        const {state, newNode, commit, flushBoardSave} = await import("/js/state.js");
        const {newEdge} = await import("/js/connections.js");
        Object.assign(state.board, {
            viewport: {x: 75, y: 110, zoom: .6},
            nodes: [["a", 0], ["b", 340]].map(([id, x]) => newNode({id, x, y: 0, w: 160, h: 100, content: id})),
            edges: [{...newEdge("a", "b"), id: "ab"}],
        });
        state.board.settings.snapEnabled = false;
        commit("seed", false);
        await flushBoardSave();
    }""")
    page.reload()
    first = page.locator('.board-node[data-id="a"]')
    expect(first).to_be_visible()
    canvas_menu = page.get_by_role("menu", name="Canvas actions")
    x, y = point(page.locator("#canvas-ruler"))
    session.send("Input.dispatchTouchEvent", {"type": "touchStart", "touchPoints": [{"x": x, "y": y}]})
    ruler_menu = page.get_by_role("menu", name="Timeline ruler actions")
    expect(ruler_menu).to_be_visible()
    session.send("Input.dispatchTouchEvent", {"type": "touchEnd", "touchPoints": []})
    ruler_menu.get_by_role("menuitem", name="Bookmark here").tap()
    page.get_by_role("dialog", name="Bookmark timeline location").get_by_role("button", name="Cancel").tap()
    expect(canvas_menu).to_have_count(0)
    session.send("Input.dispatchTouchEvent", {"type": "touchStart", "touchPoints": [{"x": 165, "y": 495}]})
    expect(canvas_menu).to_be_visible()
    session.send("Input.dispatchTouchEvent", {"type": "touchEnd", "touchPoints": []})
    expect(canvas_menu).to_be_visible()
    expect(page.get_by_role("dialog")).to_have_count(0)
    canvas_menu.get_by_role("menuitem", name="Text card", exact=True).tap()
    editor = page.get_by_role("dialog", name="Create text card")
    expect(editor).to_be_visible()
    expect(canvas_menu).to_have_count(0)
    editor.get_by_role("button", name="Cancel").tap()

    second = page.locator('.board-node[data-id="b"]')
    page.locator('[data-tool="multi"]').tap()
    first.locator(".node-text").tap()
    second.locator(".node-text").tap()
    start = point(second.locator(".node-text"))
    mark = page.locator("#canvas-ruler .ruler-readout")
    def check_center():
        expect(mark).to_be_visible()
        page.evaluate("() => new Promise(requestAnimationFrame)")
        assert abs(mark.bounding_box()["x"] - point(second)[0]) < .1
    touch_drag(session, start, [start[0] + 30, start[1] + 24], while_held=check_center)
    expect(mark).to_be_hidden()
    expect(page.locator(".board-node.selected")).to_have_count(2)
    positions = page.evaluate("""async () => (await import("/js/state.js")).state.board.nodes.map(n => [n.x, n.y])""")
    for actual, wanted in zip(positions, [[50, 40], [390, 40]]):
        assert all(abs(a - b) < .1 for a, b in zip(actual, wanted)), positions

    page.locator('[data-tool="select"]').tap()
    middle = page.locator(".edge-hit").evaluate("""p => {
        const q = p.getPointAtLength(p.getTotalLength() / 2).matrixTransform(p.getScreenCTM());
        return [q.x, q.y];
    }""")
    page.touchscreen.tap(*middle)
    page.locator('[data-path-color="#91b5ff"]').tap()
    page.get_by_label("Path pattern").select_option("dash-dot")
    expect(page.locator(".edge.selected")).to_have_css("stroke", "rgb(145, 181, 255)")
    # Drop just outside a short card. Its painted bounds and saved bounds must agree.
    end = point(second, .25, 1)
    touch_drag(session, point(page.locator('[data-path-end="to"]')), [end[0], end[1] + 3])
    edge = page.evaluate("""async () => (await import("/js/state.js")).state.board.edges[0]""")
    assert edge["toAnchor"] == "s" and abs(edge["toOffset"] - .25) < .02, edge
    assert edge["style"] == "dash-dot"
    first.locator(".node-text").tap()
    first.get_by_role("button", name="Add linked child").tap()
    expect(page.locator(".board-node")).to_have_count(3)
    expect(page.locator(".edge-hit")).to_have_count(2)
    page.keyboard.press("Control+z")
    expect(page.locator(".board-node")).to_have_count(2)
    expect(page.locator(".edge-hit")).to_have_count(1)

    page.locator('[data-tool="connect"]').tap()
    touch_drag(session, point(first.locator('[data-anchor="s"]')), [155, 490])
    expect(page.locator(".board-node")).to_have_count(3)
    expect(page.locator(".edge-hit")).to_have_count(2)
    page.keyboard.press("Control+z")
    expect(page.locator(".board-node")).to_have_count(2)


if __name__ == "__main__":
    dist = Path(__file__).resolve().parents[2] / "dist"
    with http.server.ThreadingHTTPServer(("127.0.0.1", 0), functools.partial(Handler, directory=dist)) as server:
        threading.Thread(target=server.serve_forever, daemon=True).start()
        with sync_playwright() as pw:
            browser = pw.chromium.launch(executable_path=os.getenv("WHITEBOARD_CHROMIUM"))
            context = browser.new_context(viewport={"width": 414, "height": 820}, has_touch=True, is_mobile=True)
            page = context.new_page()
            check(page, context.new_cdp_session(page), f"http://127.0.0.1:{server.server_port}/app/")
            browser.close()
        server.shutdown()
