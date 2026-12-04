"""Check board navigation and round-trip a ZIP through the header menu."""
import functools
import http.server
import io
import json
import os
import threading
import zipfile
from pathlib import Path

from playwright.sync_api import expect, sync_playwright
from canvas_gestures import Handler, start_blank_board


def check(page):
    toggle = page.get_by_role("button", name="Boards menu")
    commands = page.get_by_role("menu", name="Boards", exact=True)
    local = commands.get_by_role("menuitem", name="Local", exact=True)
    submenu = page.get_by_role("menu", name="Local boards")
    title = page.locator("#board-title")
    title.fill("First board")
    toggle.click()
    expect(commands.get_by_role("menuitem")).to_have_text(["New", "Local", "Import", "Export"])
    assert toggle.bounding_box()["x"] < page.locator(".brand").bounding_box()["x"]
    commands.get_by_role("menuitem", name="New", exact=True).click()
    chooser = page.get_by_role("dialog", name="New board")
    chooser.get_by_role("textbox", name="Board title").fill("Second board")
    chooser.get_by_role("button", name="Create board").click()
    expect(title).to_have_value("Second board")

    toggle.click()
    local.hover()
    first = submenu.get_by_role("menuitem", name="First board", exact=True)
    active = submenu.get_by_role("menuitem", name="Second board", exact=True)
    expect(active).to_have_attribute("aria-current", "true")
    expect(first).to_be_visible()
    assert submenu.bounding_box()["x"] >= commands.bounding_box()["x"] + commands.bounding_box()["width"] - 2
    first.click()
    expect(title).to_have_value("First board")
    expect(commands).to_be_hidden()
    page.reload()
    expect(title).to_have_value("First board")

    # Arrow keys navigate both levels without reaching the canvas shortcuts.
    toggle.focus()
    page.keyboard.press("ArrowDown")
    expect(commands.get_by_role("menuitem", name="New")).to_be_focused()
    page.keyboard.press("ArrowDown")
    expect(local).to_be_focused()
    page.keyboard.press("ArrowRight")
    expect(submenu.get_by_role("menuitem").first).to_be_focused()
    page.keyboard.press("ArrowLeft")
    expect(local).to_be_focused()
    expect(submenu).to_be_hidden()
    page.keyboard.press("Escape")
    expect(toggle).to_be_focused()
    expect(commands).to_be_hidden()

    toggle.click()
    local.click()
    submenu.get_by_role("menuitem", name="Manage boards").click()
    manager = page.get_by_role("dialog", name="Boards", exact=True)
    manager.locator(".board-row").filter(has_text="Second board").get_by_title("Archive board").click()
    manager.get_by_role("button", name="Close").click()
    toggle.click()
    local.hover()
    expect(submenu.get_by_role("menuitem", name="First board")).to_be_visible()
    expect(submenu.get_by_role("menuitem", name="Second board")).to_have_count(0)
    page.mouse.click(600, 310)
    expect(commands).to_be_hidden()

    def open_import():
        toggle.click()
        commands.get_by_role("menuitem", name="Import", exact=True).click()
        return page.get_by_role("dialog", name="Import", exact=True)

    importer = open_import()
    with page.expect_file_chooser() as picker:
        importer.get_by_role("button", name="Add files to this board").click()
    picker.value.set_files({"name":"notes.txt", "mimeType":"text/plain", "buffer":b"Sample from the file menu"})
    expect(page.locator(".board-node .node-text")).to_have_text("Sample from the file menu")

    toggle.click()
    commands.get_by_role("menuitem", name="Export").click()
    exporter = page.get_by_role("dialog", name="Export ZIP")
    expect(exporter.get_by_role("button", name="Export visible content")).to_be_visible()
    with page.expect_download() as download:
        exporter.get_by_role("button", name="Back up board").click()
    backup = download.value.path().read_bytes()
    with zipfile.ZipFile(io.BytesIO(backup)) as archive:
        assert json.loads(archive.read("board.json"))["title"] == "First board"
    importer = open_import()
    with page.expect_file_chooser() as picker:
        importer.get_by_role("button", name="Board backup").click()
    picker.value.set_files({"name":"archive.zip","mimeType":"application/zip","buffer":backup})
    restore = page.get_by_role("dialog", name="Restore board backup")
    expect(restore.get_by_role("button", name="Merge here")).to_be_visible()
    restore.get_by_role("button", name="As new board").click()
    expect(restore).to_have_count(0)
    expect(page.locator(".board-node .node-text")).to_have_text("Sample from the file menu")
    toggle.click()
    local.click()
    expect(submenu.get_by_role("menuitem", name="First board", exact=True)).to_have_count(2)


def touch(browser, url):
    page = browser.new_page(viewport={"width":320,"height":568}, is_mobile=True, has_touch=True)
    page.goto(url)
    start_blank_board(page)
    toggle = page.get_by_role("button", name="Boards menu")
    expect(toggle).to_be_in_viewport(ratio=1)
    toggle.tap()
    local = page.get_by_role("menuitem", name="Local", exact=True)
    local.tap()
    submenu = page.get_by_role("menu", name="Local boards")
    expect(submenu).to_be_in_viewport(ratio=1)
    submenu.get_by_role("menuitem", name="Untitled board").tap()
    expect(submenu).to_be_hidden()
    toggle.tap()
    page.get_by_role("menuitem", name="Import", exact=True).tap()
    expect(page.get_by_role("dialog", name="Import", exact=True)).to_be_visible()
    page.close()


if __name__ == "__main__":
    dist = Path(__file__).resolve().parents[2] / "dist"
    with http.server.ThreadingHTTPServer(("127.0.0.1",0),functools.partial(Handler,directory=dist)) as server, sync_playwright() as pw:
        threading.Thread(target=server.serve_forever,daemon=True).start()
        browser = pw.chromium.launch(executable_path=os.getenv("WHITEBOARD_CHROMIUM"))
        page = browser.new_page(viewport={"width":1280,"height":800}, reduced_motion="reduce")
        page.set_default_timeout(5000)
        errors = []
        page.on("pageerror", lambda e: errors.append(str(e)))
        url = f"http://127.0.0.1:{server.server_port}/app/"
        page.goto(url)
        start_blank_board(page)
        check(page)
        touch(browser, url)
        assert not errors, errors
        browser.close()
