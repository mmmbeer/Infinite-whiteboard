"""Check the public reading pages, independent copies, archive images and ZIP export."""
import functools
import http.server
import json
import os
import threading
from pathlib import Path

from playwright.sync_api import expect, sync_playwright
from canvas_gestures import Handler

DIST = Path(__file__).resolve().parents[2] / "dist"
SLUGS = ["frankenstein", "world-war-i", "world-war-ii", "apollo-11", "lewis-and-clark"]


def run(browser, origin):
    page = browser.new_page(viewport={"width": 1200, "height": 800})
    page.add_init_script("localStorage.setItem('infinite-whiteboard-tutorial-v1', '1')")
    errors = []
    page.on("pageerror", lambda e: errors.append(str(e)))

    for slug in SLUGS:
        topic = json.loads((DIST / "examples" / (slug + ".json")).read_text())
        page.goto(origin)
        page.get_by_role("link", name=topic["title"], exact=False).click()
        storyboard = topic.get("kind") == "storyboard"
        if storyboard:
            entries = topic["scenes"]
            expect(page.locator("#author .record")).to_have_count(2)
        else:
            entries = [event for chapter in topic["chapters"] for event in chapter["events"]]
        expect(page.locator(".chapter li")).to_have_count(len(entries))
        expect(page.get_by_role("heading", level=1)).to_have_text(topic["title"])
        preview = page.frame_locator("iframe")
        select = preview.get_by_role("combobox")
        expect(select).to_be_enabled()
        expect(preview.locator(".node-image")).to_have_count(len(topic["images"]) + (0 if storyboard or topic.get("defaultLayout") == "calendar" else 1))
        expect(preview.get_by_role("button", name="Previous item")).to_be_disabled()
        preview.get_by_role("button", name="Next item").click()
        assert select.input_value() == "1"
        preview.get_by_role("button", name="Fit whole board").click()
        assert select.input_value() == "all"
        preview.get_by_role("button", name="Next item").click()
        preview.get_by_role("button", name="Zoom in").click()
        if storyboard:
            expect(preview.locator(".axis-tick")).to_have_text([scene["stage"] for scene in entries])
            select.select_option(label="Closing letters · A captain turns back")
            expect(preview.locator(".axis")).to_have_count(1)
        select.select_option(label=topic["images"][1]["title" if storyboard else "caption"])
        image = preview.get_by_alt_text(topic["images"][1]["alt" if storyboard else "caption"], exact=False).last
        page.locator("iframe").evaluate("el => el.scrollIntoView({block: 'center', behavior: 'instant'})")
        assert image.evaluate("""el => {
          const card = el.getBoundingClientRect(), view = document.querySelector('#surface').getBoundingClientRect();
          return card.left < view.right && card.right > view.left && card.top < view.bottom && card.bottom > view.top;
        }""")
        assert image.evaluate("el => el.complete && el.naturalWidth > 0")
        assert page.evaluate("localStorage.getItem('infinite-whiteboard-current-board')") is None
        # Open each public launch URL in a separate browser profile.
        copy = browser.new_page()
        copy.goto(origin + "/app/?example=" + slug)
        copy.wait_for_url(origin + "/app/")
        expect(copy.locator("#board-title")).to_have_value(topic["title"])
        assert copy.evaluate("""async (expectedImages) => {
          const {boardDb, assetDb} = await import('/js/database.js');
          const board = await boardDb.get(localStorage.getItem('infinite-whiteboard-current-board'));
          const images = board.nodes.filter(n => n.type === 'image');
          return new Set(images.map(n => n.assetId)).size === expectedImages && (await Promise.all(images.map(n => assetDb.get(n.assetId))))
            .every(asset => asset.blob.size > 1000 && asset.boardId === board.id);
        }""", len(topic["images"]))
        copy.close()

    page.set_viewport_size({"width": 385, "height": 760})
    assert page.evaluate("document.documentElement.scrollWidth === innerWidth")
    page.get_by_role("link", name="Open an editable copy").click()
    page.wait_for_url(origin + "/app/")
    original = page.evaluate("localStorage.getItem('infinite-whiteboard-current-board')")
    assert original
    expect(page.locator(".board-node").first).to_be_visible()
    page.set_viewport_size({"width": 1200, "height": 800})
    title = page.get_by_role("textbox", name="Board title")
    title.fill("My expedition notes")
    page.wait_for_function("document.querySelector('#save-status').textContent === 'Saved locally'")
    page.reload()
    expect(title).to_have_value("My expedition notes")
    page.goto(origin + "/examples/lewis-and-clark.html")
    expect(page.frame_locator("iframe").get_by_role("combobox")).to_be_enabled()
    assert page.evaluate("localStorage.getItem('infinite-whiteboard-current-board')") == original

    page.get_by_role("link", name="Open an editable copy").click()
    page.wait_for_url(origin + "/app/")
    expect(title).to_have_value("Lewis and Clark expedition timeline")
    assert page.evaluate("localStorage.getItem('infinite-whiteboard-current-board')") != original
    result = page.evaluate("""async () => {
      const {boardDb} = await import('/js/database.js');
      const {createBoardArchive} = await import('/js/exporter.js');
      const {readZip} = await import('/js/zip.js');
      const entries = await readZip(await createBoardArchive(false, null));
      const board = JSON.parse(new TextDecoder().decode(entries.get('board.json')));
      const boards = await boardDb.all();
      return { titles: boards.map(b => b.title), images: board.assetManifest
        .filter(asset => entries.get('assets/' + asset.name)?.length > 1000).length };
    }""")
    assert set(result["titles"]) == {"My expedition notes", "Lewis and Clark expedition timeline"}
    assert result["images"] == 3
    # A failed asset download must leave the selected board and its files intact.
    current = page.evaluate("localStorage.getItem('infinite-whiteboard-current-board')")
    page.route("**/assets/history/liftoff.webp", lambda route: route.fulfill(status=503, body="Unavailable"))
    page.goto(origin + "/app/?example=apollo-11")
    expect(page.get_by_role("heading", name="Infinite Whiteboard could not start")).to_be_visible()
    assert page.evaluate("localStorage.getItem('infinite-whiteboard-current-board')") == current
    assert page.evaluate("async () => (await (await import('/js/database.js')).boardDb.all()).length") == 2
    assert not errors, errors
    page.close()


if __name__ == "__main__":
    server = http.server.ThreadingHTTPServer(("127.0.0.1", 0), functools.partial(Handler, directory=DIST))
    threading.Thread(target=server.serve_forever, daemon=True).start()
    try:
        with sync_playwright() as pw:
            browser = pw.chromium.launch(executable_path=os.getenv("WHITEBOARD_CHROMIUM"), args=["--no-sandbox"])
            run(browser, f"http://127.0.0.1:{server.server_port}")
            browser.close()
    finally:
        server.shutdown()
