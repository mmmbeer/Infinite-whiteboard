"""Verify a cached legacy embed can upgrade and the compact calendar remains readable."""
import functools
import http.server
import os
import threading
from urllib.parse import urlsplit

from playwright.sync_api import expect, sync_playwright
from historical_examples import DIST, Handler


class UpgradeHandler(Handler):
    def do_GET(self):
        url = urlsplit(self.path)
        if url.path == "/prime":
            self.send_response(200)
            self.send_header("Content-Type", "text/html")
            self.end_headers()
            self.wfile.write(b'<link rel="stylesheet" href="/css/canvas.css"><script type="module" src="/js/example-viewer.js"></script>')
        elif not url.query and url.path in ("/js/example-viewer.js", "/css/canvas.css"):
            self.send_response(200)
            self.send_header("Content-Type", "text/javascript" if url.path.endswith(".js") else "text/css")
            self.send_header("Cache-Control", "public, max-age=86400")
            self.end_headers()
            self.wfile.write(b"/* Previous release: no exported start and no ruler mark styles. */")
        else:
            super().do_GET()


def check(browser, origin):
    page = browser.new_page(viewport={"width": 1250, "height": 600})
    errors = []
    page.on("pageerror", lambda error: errors.append(str(error)))
    page.goto(origin + "/prime")
    assert page.evaluate("async () => typeof (await import('/js/example-viewer.js')).start") == "undefined"
    page.goto(origin + "/examples/lewis-and-clark.html")
    preview = page.frame_locator("iframe")
    preview.get_by_role("button", name="Chapters").click()
    preview.get_by_role("button", name="Compare routes: Source workshop").click()
    expect(preview.locator('#chapter-nav [aria-current="true"]')).to_have_text("Workshop")
    expect(preview.locator('.shape-label')).to_have_text(["Lewis · Marias", "Clark · Yellowstone"])
    preview.get_by_role("button", name="Date scale").click()
    expect(preview.get_by_role("button", name="Chapters")).to_be_visible()
    preview.get_by_role("button", name="Fit whole board").click()
    frame = next(f for f in page.frames if "/viewer.html" in f.url)
    for width in [1250, 390]:
        page.set_viewport_size({"width": width, "height": 760})
        preview.get_by_role("button", name="Fit whole board").click()
        assert frame.evaluate("""() => {
            const ticks = [...document.querySelectorAll('.ruler-mark.major b')];
            return ticks.length > 1 && ticks.every((tick, i) => getComputedStyle(tick.parentElement).position === 'absolute'
              && (!i || tick.getBoundingClientRect().left >= ticks[i-1].getBoundingClientRect().right));
        }""")
    result = frame.evaluate("""async () => {
      const {state:{board}} = await import('/js/state.js');
      const departure = board.nodes.find(n => n.title === 'Departure from Camp Dubois');
      const map = board.nodes.find(n => n.type === 'image' && n.title.includes('1814'));
      const area = [...board.nodes, ...board.groups];
      const bottom = Math.max(...area.map(n => n.y+n.h)), top = Math.min(...area.map(n => n.y));
      return {gap: map.y - (departure.y + departure.h), offset: map.x-departure.x, height: bottom-top,
        laneCount: board.axes[0].lanes.length, assetsBound: board.nodes.some(n => n.type === 'image' && n.axisBinding)};
    }""")
    assert 0 <= result["gap"] <= 32 and result["offset"] == 0, result
    assert result["laneCount"] == 1 and not result["assetsBound"], result
    assert result["height"] < 1600, result
    preview.get_by_role("combobox").select_option(label="1806-07-03 · Separate routes east")
    preview.get_by_role("button", name="Chapters").click()
    expect(preview.get_by_role("combobox").locator("option:checked")).to_contain_text("Separate routes east")
    assert not errors, errors
    page.close()


if __name__ == "__main__":
    server = http.server.ThreadingHTTPServer(("127.0.0.1", 0), functools.partial(UpgradeHandler, directory=DIST))
    threading.Thread(target=server.serve_forever, daemon=True).start()
    try:
        with sync_playwright() as pw:
            browser = pw.chromium.launch(executable_path=os.getenv("WHITEBOARD_CHROMIUM"), args=["--no-sandbox"])
            check(browser, f"http://127.0.0.1:{server.server_port}")
            browser.close()
    finally:
        server.shutdown()
