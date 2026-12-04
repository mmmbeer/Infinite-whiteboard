"""Exercise the Moon specimen, public field notebook and independent local copies."""
import functools
import http.server
import os
import threading

from playwright.sync_api import expect, sync_playwright
from historical_examples import DIST, Handler


def inspect_notebook(browser, origin):
    page = browser.new_page(viewport={"width": 390, "height": 820})
    page.add_init_script("localStorage.setItem('infinite-whiteboard-tutorial-v1', '1')")
    errors = []
    page.on("pageerror", lambda error: errors.append(str(error)))
    page.goto(origin)
    detail = page.get_by_role("button", name="Move the enlarged crater detail")
    original = detail.bounding_box()
    detail.press("ArrowLeft")
    assert detail.bounding_box()["x"] < original["x"]
    page.get_by_role("button", name="Reset layout").click()
    assert abs(detail.bounding_box()["x"] - original["x"]) < 1

    page.get_by_role("link", name="Explore the lunar notebook").click()
    expect(page.get_by_role("heading", level=1)).to_have_text("Lunar notebook")
    assert page.evaluate("document.documentElement.scrollWidth === innerWidth")
    frame = page.frame_locator("iframe")
    menu = frame.get_by_role("combobox")
    expect(menu).to_be_enabled()
    expect(frame.locator(".group-box")).to_have_count(4)
    expect(frame.locator(".drawing-art")).to_have_count(2)
    expect(frame.locator(".node-image")).to_have_count(3)
    frame.get_by_role("button", name="Fit whole board").click()
    menu.select_option(label="My observing entry")
    assert frame.locator(".node-title", has_text="My observing entry").evaluate("""el => {
        const item = el.getBoundingClientRect(), view = document.querySelector('#surface').getBoundingClientRect();
        return item.left < view.right && item.right > view.left && item.top < view.bottom && item.bottom > view.top;
    }""")
    assert page.evaluate("localStorage.getItem('infinite-whiteboard-current-board')") is None

    page.get_by_role("link", name="Open an editable copy").click()
    page.wait_for_url(origin + "/app/")
    expect(page.locator("#board-title")).to_have_value("Lunar notebook")
    page.set_viewport_size({"width": 1200, "height": 800})
    title = page.get_by_role("textbox", name="Board title")
    expect(title).to_have_value("Lunar notebook")
    title.fill("My lunar observations")
    page.wait_for_function("document.querySelector('#save-status').textContent === 'Saved locally'")
    page.reload()
    expect(title).to_have_value("My lunar observations")
    previous = page.evaluate("localStorage.getItem('infinite-whiteboard-current-board')")
    page.goto(origin + "/app/?example=lunar-notebook")
    page.wait_for_url(origin + "/app/")
    expect(title).to_have_value("Lunar notebook")
    assert page.evaluate("""async previous => {
        const {boardDb, assetDb} = await import('/js/database.js');
        const old = await boardDb.get(previous);
        const board = await boardDb.get(localStorage.getItem('infinite-whiteboard-current-board'));
        const oldAssets = new Set(old.nodes.map(n => n.assetId).filter(Boolean));
        const images = board.nodes.filter(n => n.assetId);
        const files = await Promise.all(images.map(n => assetDb.get(n.assetId)));
        const {createBoardArchive} = await import('/js/exporter.js');
        const {readZip} = await import('/js/zip.js');
        const zip = await readZip(await createBoardArchive(false, null));
        const manifest = JSON.parse(new TextDecoder().decode(zip.get('board.json'))).assetManifest;
        return manifest.length === 3 && manifest.every(asset => zip.get('assets/' + asset.name)?.length > 1000)
          && old.id !== board.id && old.title === 'My lunar observations'
          && images.length === 3 && images.every(n => !oldAssets.has(n.assetId))
          && files.every(f => f.boardId === board.id && f.blob.size > 1000)
          && board.bookmarks.length === 4 && board.layers.find(l => l.name === 'Plate annotations').items.length === 2;
    }""", previous)
    assert not errors, errors
    page.close()


if __name__ == "__main__":
    server = http.server.ThreadingHTTPServer(("127.0.0.1", 0), functools.partial(Handler, directory=DIST))
    threading.Thread(target=server.serve_forever, daemon=True).start()
    try:
        with sync_playwright() as pw:
            browser = pw.chromium.launch(executable_path=os.getenv("WHITEBOARD_CHROMIUM"), args=["--no-sandbox"])
            inspect_notebook(browser, f"http://127.0.0.1:{server.server_port}")
            browser.close()
    finally:
        server.shutdown()
