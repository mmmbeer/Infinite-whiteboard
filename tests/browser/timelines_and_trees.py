"""Exercise timeline editing, connector drops, prerequisite tracing, and viewport culling."""
import functools
import http.server
import os
import re
import threading
from pathlib import Path
from playwright.sync_api import expect, sync_playwright
from canvas_gestures import Handler, point


def drag(page, start, end):
    page.mouse.move(*start)
    page.mouse.down()
    page.mouse.move(*end, steps=8)
    page.mouse.up()


def board(page):
    return page.evaluate("async () => (await import('/js/state.js')).state.board")


def timeline(page):
    page.mouse.dblclick(210, 200)
    page.locator('[data-create="axis"]').click()
    page.locator('[data-axis-mode]').select_option("date")
    page.get_by_label("Timeline start").fill("2024-02-24")
    page.get_by_label("Timeline end").fill("2024-02-01")
    page.get_by_role("button", name="Add axis", exact=True).click()
    expect(page.get_by_role("dialog")).to_be_visible()
    page.get_by_label("Timeline end").fill("2024-03-05")
    page.locator("[data-lane-names]").fill("Design, Build")
    page.get_by_role("button", name="Add axis", exact=True).click()
    expect(page.locator(".timeline-lane")).to_have_count(2)
    page.get_by_role("button", name="Add milestone").click()
    page.get_by_label("Start date", exact=True).fill("2024-02-27")
    page.get_by_label("Lane", exact=True).select_option(label="Build")
    card = page.locator(".board-node.selected")
    expect(card.locator(".event-date")).to_have_text("2024-02-27")
    handle = point(card.locator('[data-stretch="end"]'))
    drag(page, handle, [handle[0]+180, handle[1]])
    expect(card.locator(".event-date")).to_have_text("2024-02-27 / 2024-02-29")
    node = board(page)["nodes"][0]
    assert abs(node["w"] - 180) < .01
    header = point(card.locator(".node-bar"), .35)
    drag(page, header, [header[0]+90, header[1]-130])
    after = board(page)
    binding = after["nodes"][0]["axisBinding"]
    assert [binding["value"], binding["endDate"], binding["laneId"]] == [
        "2024-02-28", "2024-03-01", after["axes"][0]["lanes"][0]["id"]], binding
    page.keyboard.press("Control+z")
    assert board(page)["nodes"][0]["axisBinding"] == node["axisBinding"]
    page.locator(".axis-label").click()
    page.get_by_role("button", name="Add event", exact=True).click()
    expect(page.locator(".date-range")).to_have_count(2)
    page.locator(".axis-label").click()
    page.get_by_label("Orientation").select_option("y")
    expect(page.locator('[data-timeline="y"]')).to_have_count(2)
    page.get_by_role("button", name="Add lane").click()
    last = page.get_by_label("Lane name", exact=True).last
    last.fill("Verify")
    last.press("Tab")
    expect(page.locator(".timeline-lane").last).to_have_text("Verify")
    page.evaluate("async () => (await import('/js/state.js')).flushBoardSave()")
    page.reload()
    expect(page.locator(".timeline-lane")).to_have_count(3)
    expect(page.locator('[data-timeline="y"]')).to_have_count(2)


def tree(page):
    page.evaluate("""async () => {
      const {state,newNode,commit,flushBoardSave} = await import('/js/state.js');
      Object.assign(state.board,{axes:[],nodes:[newNode({id:'root',title:'Root',x:0,y:0}),
        newNode({id:'far',title:'Remote card',x:12000,y:0})],edges:[],viewport:{x:130,y:120,zoom:1}});
      commit('seed',false); await flushBoardSave();
    }""")
    page.reload()
    root = page.locator('[data-id="root"].board-node')
    expect(root).to_be_visible()
    expect(page.locator(".board-node")).to_have_count(1)
    page.locator('[data-tool="connect"]').click()
    start = point(root.locator('[data-anchor="e"]'))
    page.mouse.move(*start)
    page.mouse.down()
    page.mouse.move(660, 310, steps=6)
    page.keyboard.press("Escape")
    page.mouse.up()
    expect(page.locator(".board-node")).to_have_count(1)
    drag(page, start, [650, 320])
    expect(page.locator(".board-node")).to_have_count(2)
    expect(page.locator(".edge-hit")).to_have_count(1)
    page.get_by_role("button", name="Highlight prerequisites").click()
    expect(root).to_have_class(re.compile("in-trace"))
    expect(page.locator(".edge-group.in-trace")).to_have_count(1)
    page.get_by_role("button", name="Clear prerequisites").click()
    expect(page.locator(".in-trace")).to_have_count(0)
    original = board(page)["nodes"][-1]
    root.locator(".node-title").click()
    page.get_by_role("button", name="Arrange as tree", exact=True).click()
    arranged = board(page)["nodes"][-1]
    assert arranged["y"] >= 160 and arranged["x"] != original["x"]
    page.keyboard.press("Control+z")
    assert board(page)["nodes"][-1]["x"] == original["x"]
    page.keyboard.press("Control+z")
    expect(page.locator(".board-node")).to_have_count(1)
    page.locator("#search-btn").click()
    page.get_by_text("Remote card", exact=True).first.click()
    expect(page.locator('[data-id="far"].board-node')).to_be_visible()
    expect(root).to_have_count(0)


if __name__ == "__main__":
    dist = Path(__file__).resolve().parents[2] / "dist"
    with http.server.ThreadingHTTPServer(("127.0.0.1", 0), functools.partial(Handler, directory=dist)) as server:
        threading.Thread(target=server.serve_forever, daemon=True).start()
        with sync_playwright() as pw:
            browser = pw.chromium.launch(executable_path=os.getenv("WHITEBOARD_CHROMIUM"))
            page = browser.new_page(viewport={"width":1440, "height":900})
            page.set_default_timeout(6500)
            errors = []
            page.on("pageerror", lambda error: errors.append(str(error)))
            page.goto(f"http://127.0.0.1:{server.server_port}/app/")
            page.locator("[data-tutorial-skip]").click()
            timeline(page)
            tree(page)
            assert not errors, errors
            browser.close()
