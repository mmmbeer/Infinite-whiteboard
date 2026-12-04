"""Check first-run, workspace, and use-case entry points against the deployable app."""
import functools
import http.server
import os
import threading
from pathlib import Path

from playwright.sync_api import expect, sync_playwright
from canvas_gestures import Handler


def chooser(page):
    return page.get_by_role("dialog", name="New board", exact=True)


def create(page):
    chooser(page).get_by_role("button", name="Create board").click()
    expect(chooser(page)).to_have_count(0)


def workspace_chooser(page):
    page.get_by_role("button", name="Boards menu").click()
    page.get_by_role("menuitem", name="New", exact=True).click()
    expect(chooser(page)).to_be_visible()


def board(page):
    return page.evaluate("async () => (await import('/js/state.js')).state.board")


def board_count(page):
    return page.evaluate("async () => (await (await import('/js/database.js')).boardDb.all()).length")


def desktop(browser, origin):
    page = browser.new_page(viewport={"width": 1280, "height": 800})
    errors = []
    page.on("pageerror", lambda error: errors.append(str(error)))
    page.goto(origin + "/app/")
    dialog = chooser(page)
    expect(dialog.get_by_role("radio")).to_have_count(6)
    expect(dialog.get_by_role("radio", name="Blank board")).to_be_checked()
    expect(dialog.get_by_label("Show timeline ruler")).not_to_be_checked()
    assert board_count(page) == 0
    page.keyboard.press("Escape")
    page.wait_for_url(origin + "/")
    page.get_by_role("link", name="Open app", exact=True).click()
    dialog.get_by_role("textbox", name="Board title").fill("Sprint planning")
    dialog.get_by_role("radio", name="Blank board").focus()
    page.keyboard.press("ArrowRight")
    expect(dialog.get_by_role("radio", name="Project planner")).to_be_checked()
    expect(dialog.get_by_role("textbox")).to_have_value("Sprint planning")
    # A failed write must allow a retry without creating a blank or partial board.
    page.evaluate("""async () => {
      const { boardDb } = await import('/js/database.js');
      const put = boardDb.put;
      boardDb.put = async () => {
        boardDb.put = put;
        throw Error('Simulated storage failure');
      };
    }""")
    dialog.get_by_role("button", name="Create board").click()
    expect(dialog.get_by_role("alert")).to_contain_text("Simulated storage failure")
    assert board_count(page) == 0
    create(page)
    page.get_by_role("button", name="End tour").click()
    project = board(page)
    assert project["title"] == "Sprint planning" and len(project["nodes"]) == 4
    assert len({node["groupId"] for node in project["nodes"]}) == len(project["groups"]) == 3
    assert board_count(page) == 1
    expect(page.locator(".board-node")).to_have_count(4)
    expect(page.locator("#canvas-ruler")).to_be_hidden()

    workspace_chooser(page)
    dialog.get_by_text("Timeline", exact=True).click()
    dialog.get_by_role("button", name="Cancel").click()
    expect(page.get_by_role("button", name="Boards menu")).to_be_focused()
    assert board_count(page) == 1 and board(page)["id"] == project["id"]
    workspace_chooser(page)
    dialog.get_by_role("radio", name="Timeline").check()
    expect(dialog.get_by_label("Show timeline ruler")).not_to_be_checked()
    dialog.get_by_label("Show timeline ruler").check()
    create(page)
    timeline = board(page)
    axis, = timeline["axes"]
    assert timeline["title"] == "Timeline" and axis["mode"] == "date"
    assert {node["axisBinding"]["laneId"] for node in timeline["nodes"]} == {lane["id"] for lane in axis["lanes"]}
    assert all(node["axisBinding"]["axisId"] == axis["id"] for node in timeline["nodes"])
    page.reload()
    expect(page.get_by_role("textbox", name="Board title")).to_have_value("Timeline")
    expect(dialog).to_have_count(0)
    expect(page.locator("#canvas-ruler")).to_be_visible()
    assert board_count(page) == 2

    # Save an image template, then remove the source and its original asset.
    template_id = page.evaluate("""async () => {
      const { state, newNode, createBoard, deleteBoard } = await import('/js/state.js');
      const { assetDb } = await import('/js/database.js');
      const { saveTemplate } = await import('/js/templates.js');
      const canvas = document.createElement('canvas');
      await assetDb.put({id:'original', blob:await new Promise(resolve => canvas.toBlob(resolve))});
      const node = newNode({type:'image', assetId:'original', groupId:'frame', title:'Photo'});
      const group = {id:'frame',title:'Reference',x:0,y:0,w:320,h:220,manualSize:true};
      const source = await createBoard('Temporary', {...state.board,nodes:[node],groups:[group],axes:[],edges:[]});
      state.selected.add('frame');
      await saveTemplate('Photo & notes');
      await deleteBoard(source.id);
      if (await assetDb.get('original')) throw Error('Source image still exists');
      return node.id;
    }""")
    page.reload()
    workspace_chooser(page)
    dialog.get_by_role("radio", name="Photo & notes").check()
    expect(dialog.get_by_label("Show timeline ruler")).not_to_be_checked()
    dialog.get_by_label("Show timeline ruler").check()
    create(page)
    saved = board(page)
    assert saved["title"] == "Photo & notes" and saved["nodes"][0]["id"] != template_id
    assert saved["settings"]["ruler"]["visible"]
    assert saved["groups"][0]["id"] == saved["nodes"][0]["groupId"] != "frame"
    assert page.evaluate("async () => !!(await (await import('/js/database.js')).assetDb.get('original'))?.blob")
    assert board_count(page) == 3

    for path, choice, nodes, edges in [
        ("research-synthesis", "Research map", 4, 4),
        ("story-worldbuilding", "Story world", 4, 3),
        ("teaching-learning", "Skill tree", 5, 5),
    ]:
        page.goto(origin + "/use-cases/" + path + ".html")
        page.get_by_role("link", name="Start a", exact=False).click()
        expect(dialog.get_by_role("radio", name=choice)).to_be_checked()
        create(page)
        page.wait_for_url(origin + "/app/")
        result = board(page)
        ids = {node["id"] for node in result["nodes"]}
        assert result["title"] == choice and len(ids) == nodes and len(result["edges"]) == edges
        assert all(edge["from"] in ids and edge["to"] in ids for edge in result["edges"])
    assert board_count(page) == 6
    assert not errors, errors
    page.close()


def mobile(browser, origin):
    page = browser.new_page(viewport={"width": 360, "height": 640}, is_mobile=True, has_touch=True)
    page.goto(origin + "/app/")
    dialog = chooser(page)
    tile = dialog.locator("label").filter(has_text="Skill tree")
    tile.tap()
    expect(dialog.get_by_role("radio", name="Skill tree")).to_be_checked()
    submit = dialog.get_by_role("button", name="Create board")
    expect(submit).to_be_in_viewport(ratio=1)
    assert dialog.evaluate("el => el.scrollWidth === el.clientWidth")
    dialog.get_by_text("Blank board", exact=True).tap()
    submit.tap()
    expect(page.get_by_role("button", name="End tour")).to_be_visible()
    result = board(page)
    assert result["title"] == "Untitled board" and not any(result[k] for k in ["nodes", "edges", "axes", "groups"])
    assert not result["settings"]["ruler"]["visible"]
    assert board_count(page) == 1
    page.close()


if __name__ == "__main__":
    dist = Path(__file__).resolve().parents[2] / "dist"
    handler = functools.partial(Handler, directory=dist)
    with http.server.ThreadingHTTPServer(("127.0.0.1", 0), handler) as server, sync_playwright() as pw:
        threading.Thread(target=server.serve_forever, daemon=True).start()
        browser = pw.chromium.launch(executable_path=os.getenv("WHITEBOARD_CHROMIUM"))
        origin = f"http://127.0.0.1:{server.server_port}"
        desktop(browser, origin)
        mobile(browser, origin)
        browser.close()
