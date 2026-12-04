"""Check chapter navigation and loading feedback under controlled network delays."""
import functools
import http.server
import os
import threading

from playwright.sync_api import expect, sync_playwright
from historical_examples import DIST, Handler


def check(browser, origin):
    page = browser.new_page(viewport={"width": 390, "height": 740}, reduced_motion="reduce")
    topic = "**/examples/world-war-ii.json"
    photo = "**/assets/history/omaha.webp"
    page.add_init_script("localStorage.setItem('infinite-whiteboard-tutorial-v1', '1')")
    records, photos = [], []
    page.route(topic, lambda route: records.append(route))
    page.route(photo, lambda route: photos.append(route))
    with page.expect_request(lambda req: req.url.endswith("/examples/world-war-ii.json")):
        page.goto(origin + "/examples/viewer.html?example=world-war-ii", wait_until="domcontentloaded")
    status = page.get_by_role("status")
    expect(status).to_have_text("Loading whiteboard…")
    expect(page.locator("#surface")).to_have_attribute("aria-busy", "true")
    assert status.evaluate("el => getComputedStyle(el, '::before').animationName") == "none"
    with page.expect_request(lambda req: req.url.endswith("/omaha.webp")):
        records.pop().continue_()
    expect(status).to_have_text("Loading images…")
    expect(page.locator("#surface")).to_have_attribute("aria-busy", "false")
    tabs = page.get_by_role("navigation", name="Timeline chapters").get_by_role("button")
    expect(tabs).to_have_count(7)
    for index in [4, 1, 6]:
        tabs.nth(index).click()
        expect(tabs.nth(index)).to_have_attribute("aria-current", "true")
        assert page.evaluate("""() => {
            const select = document.querySelector('#stop'), name = select.selectedOptions[0].textContent.split(' · ').at(-1);
            const view = document.querySelector('#surface').getBoundingClientRect();
            return [...document.querySelectorAll('.node-title')].some(title => {
                if (title.textContent !== name) return false;
                const rect = title.closest('.board-node').getBoundingClientRect();
                return rect.left >= view.left && rect.right <= view.right && rect.top >= view.top && rect.bottom <= view.bottom;
            });
        }""")
    photos.pop().fulfill(status=503, body="Unavailable")
    expect(page.get_by_role("alert")).to_have_text("Some images could not load.")
    expect(page.get_by_role("combobox")).to_be_enabled()
    page.unroute(topic)
    page.unroute(photo)
    page.get_by_role("button", name="Try again").click()
    expect(page.get_by_role("combobox")).to_be_enabled()
    expect(page.locator("#example-loading")).to_be_hidden()
    expect(page.locator("#viewer-error")).to_be_hidden()

    page.route(topic, lambda route: route.fulfill(status=503, body="Unavailable"))
    page.reload()
    expect(page.get_by_role("alert")).to_contain_text("example could not be loaded")
    expect(page.locator("#example-loading")).to_be_hidden()
    page.unroute(topic)
    page.get_by_role("button", name="Try again").click()
    expect(page.get_by_role("combobox")).to_be_enabled()

    page.route(photo, lambda route: photos.append(route))
    with page.expect_request(lambda req: req.url.endswith("/omaha.webp")):
        page.goto(origin + "/app/?example=world-war-ii&layout=calendar", wait_until="domcontentloaded")
    expect(page.locator("#example-loading")).to_be_visible()
    expect(page.locator("#viewport")).to_have_attribute("aria-busy", "true")
    photos.pop().continue_()
    page.wait_for_url(origin + "/app/")
    expect(page.locator("#example-loading")).to_be_hidden()
    assert page.evaluate("""async () => {
        const {boardDb} = await import('/js/database.js');
        const board = await boardDb.get(localStorage.getItem('infinite-whiteboard-current-board'));
        return board.axes.some(axis => axis.mode === 'date') && board.nodes.some(n => n.axisBinding?.endDate);
    }""")
    page.close()


if __name__ == "__main__":
    server = http.server.ThreadingHTTPServer(("127.0.0.1", 0), functools.partial(Handler, directory=DIST))
    threading.Thread(target=server.serve_forever, daemon=True).start()
    try:
        with sync_playwright() as pw:
            browser = pw.chromium.launch(executable_path=os.getenv("WHITEBOARD_CHROMIUM"), args=["--no-sandbox"])
            check(browser, f"http://127.0.0.1:{server.server_port}")
            browser.close()
    finally:
        server.shutdown()
