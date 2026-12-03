"""Exercise drawing, tabular paste, CSV uploads, and agent edits in the distribution."""
import functools
import http.server
import os
import threading
from pathlib import Path

from playwright.sync_api import expect, sync_playwright
from canvas_gestures import start_blank_board, Handler, point, touch_drag


def board(page):
    return page.evaluate("window.infiniteWhiteboard.inspectBoard()")


def draw_pen(session, points):
    x, y = points[0]
    session.send("Input.dispatchMouseEvent", {"type": "mousePressed", "pointerType": "pen", "button": "left", "buttons": 1, "x": x, "y": y})
    for x, y in points[1:]:
        session.send("Input.dispatchMouseEvent", {"type": "mouseMoved", "pointerType": "pen", "buttons": 1, "x": x, "y": y})
    session.send("Input.dispatchMouseEvent", {"type": "mouseReleased", "pointerType": "pen", "button": "left", "x": x, "y": y})


def drawing(page):
    # Upload a real image, then draw over its pixels.
    png = page.evaluate("""() => {
        const c = document.createElement("canvas"); c.width=240; c.height=160;
        const ctx=c.getContext("2d"); ctx.fillStyle="white"; ctx.fillRect(0,0,240,160);
        return Array.from(Uint8Array.from(atob(c.toDataURL().split(",")[1]), c => c.charCodeAt(0)));
    }""")
    page.locator("#file-input").set_input_files({"name":"map.png","mimeType":"image/png","buffer":bytes(png)})
    image = page.locator(".node-image")
    expect(image).to_be_visible()
    x,y = point(image)
    page.get_by_role("button",name="Draw",exact=True).click()
    session = page.context.new_cdp_session(page)
    draw_pen(session, [(x-55,y), (x-38,y+12), (x-25,y-12), (x+10,y+20)])
    art = page.locator(".drawing-art")
    expect(art).to_have_count(1)
    stroke = board(page)["board"]["nodes"][-1]
    assert len(stroke["points"]) >= 4 and stroke["shape"] == "freehand"
    page.get_by_role("button", name="Draw", exact=True).click()
    page.get_by_role("button", name="Ellipse", exact=True).click()
    page.keyboard.down("Shift")
    page.mouse.move(x-70,y-30); page.mouse.down(); page.mouse.move(x+20,y+30,steps=8); page.mouse.up()
    page.keyboard.up("Shift")
    ellipse = board(page)["board"]["nodes"][-1]
    assert ellipse["shape"] == "ellipse" and ellipse["w"] == ellipse["h"]
    page.get_by_role("button", name="Draw", exact=True).click()
    page.get_by_role("button", name="Diamond", exact=True).click()
    page.mouse.click(360,200)
    page.get_by_role("button",name="Select",exact=True).click()
    diamond = board(page)["board"]["nodes"][-1]
    assert diamond["shape"] == "diamond"
    page.locator("#inspector [data-field=content]").fill("Approved?")
    expect(page.locator(".shape-label")).to_have_text("Approved?")
    dx,dy = point(page.locator(".shape-label"))
    page.mouse.move(dx,dy); page.mouse.down(); page.mouse.move(dx+30,dy+60,steps=6); page.mouse.up()
    assert board(page)["board"]["nodes"][-1]["y"] > diamond["y"]+40
    # Select the image and its stroke through their normal hit targets, then frame them.
    page.mouse.click(x+75,y+10)
    page.keyboard.down("Control"); page.mouse.click(x-38,y+12); page.keyboard.up("Control")
    assert len(board(page)["selection"]) == 2
    page.keyboard.press("Control+g")
    items = board(page)["board"]["nodes"]
    assert items[0]["groupId"] and items[0]["groupId"] == items[1]["groupId"]
    # Drawing over the frame then cancelling must leave no partial object.
    page.keyboard.press("d")
    page.mouse.move(220,500); page.mouse.down(); page.mouse.move(360,560); page.keyboard.press("Escape"); page.mouse.up()
    assert len(board(page)["board"]["nodes"]) == 4
    # Export renders vector geometry over the white image.
    red = page.evaluate("""async id => {
      const {renderRegion} = await import("/js/screenshot.js");
      const n = infiniteWhiteboard.inspectBoard().board.nodes.find(n => n.id === id);
      const blob = await renderRegion(n,{scale:1}), img = await createImageBitmap(blob);
      const c=document.createElement("canvas"); c.width=img.width; c.height=img.height;
      const ctx=c.getContext("2d"); ctx.drawImage(img,0,0);
      const data=ctx.getImageData(0,0,c.width,c.height).data;
      return data.filter((v,i) => i%4===0 && v===255 && data[i+1]===113 && data[i+2]===91).length;
    }""",stroke["id"])
    assert red > 30


def spreadsheet(page):
    data = "Year\tTrack\tEvent\tNotes\tTags\n" + "\n".join(
        f"{1800+i//2}\t{'A' if i%2 else 'B'}\tEvent {i}\tArchive\thistory; source" for i in range(40))
    def paste(text):
        page.locator("#viewport").evaluate("""(el, text) => {
          el.focus(); const data=new DataTransfer(); data.setData('text/plain',text);
          el.dispatchEvent(new ClipboardEvent('paste',{bubbles:true,clipboardData:data}));
        }""",text)
    paste(data)
    dialog = page.get_by_role("dialog",name="Import spreadsheet")
    expect(dialog.get_by_text("Preview · 40 rows")).to_be_visible()
    dialog.get_by_role("button",name="Import cards").click()
    result = board(page)["board"]
    assert len(result["nodes"]) == 44 and len(result["axes"]) == 1
    assert result["nodes"][-1]["tags"] == ["history","source"] and result["nodes"][-1]["description"] == "Archive"
    page.locator("#undo-btn").click()
    assert len(board(page)["board"]["nodes"]) == 4 and not board(page)["board"]["axes"]
    page.locator("#redo-btn").click()
    csv = {"name":"notes.csv","mimeType":"text/csv","buffer":b'Heading,Body\r\n"Clue, 1","Two\nlines"'}
    page.locator("#file-input").set_input_files(csv)
    dialog.get_by_text("First row contains column names").check()
    dialog.locator("[data-column=description]").select_option("1")
    dialog.get_by_role("button",name="Import cards").click()
    last = board(page)["board"]["nodes"][-1]
    assert last["title"] == "Clue, 1" and last["description"] == "Two\nlines"
    paste("Title\tDate\nMissing\t1900-02-29")
    expect(dialog.get_by_role("button",name="Import cards")).to_be_disabled()
    dialog.get_by_role("button",name="Cancel").click()
    assert len(board(page)["board"]["nodes"]) == 45


def agents(page):
    page.locator("#settings-btn").click()
    page.get_by_role("button",name="Agent editing").click()
    dialog = page.get_by_role("dialog",name="Agent editing")
    dialog.get_by_label("Edit batch").fill('{"actions":[{"op":"create_card","ref":"a","title":"One"},{"op":"create_card","ref":"b","title":"Two"},{"op":"connect_cards","from":"a","to":"b"},{"op":"set_selection","ids":["a","b"]},{"op":"update_selection","changes":{"category":"Skills"}}]}')
    dialog.get_by_role("button",name="Apply batch").click()
    result = board(page)
    assert [n["category"] for n in result["board"]["nodes"][-2:]] == ["Skills","Skills"]
    assert len(result["board"]["edges"]) == 1 and len(result["selection"]) == 2
    page.locator("#undo-btn").click()
    assert len(board(page)["board"]["nodes"]) == 45 and not board(page)["board"]["edges"]
    page.locator("#redo-btn").click()
    page.wait_for_function("document.querySelector('#save-status').textContent === 'Saved locally'")
    page.reload()
    page.wait_for_function("window.infiniteWhiteboard")
    assert len(board(page)["board"]["nodes"]) == 47


def touch_and_agent_tools(browser, url):
    context = browser.new_context(viewport={"width":390,"height":844},is_mobile=True,has_touch=True)
    page = context.new_page()
    page.goto(url)
    start_blank_board(page)
    page.get_by_role("button",name="Draw",exact=True).tap()
    page.get_by_role("button",name="Freehand",exact=True).tap()
    session = context.new_cdp_session(page)
    touch_drag(session,(90,420),(280,505))
    assert len(board(page)["board"]["nodes"]) == 1
    session.send("Input.dispatchTouchEvent",{"type":"touchStart","touchPoints":[{"x":150,"y":550,"id":1}]})
    session.send("Input.dispatchTouchEvent",{"type":"touchStart","touchPoints":[{"x":150,"y":550,"id":1},{"x":250,"y":550,"id":2}]})
    session.send("Input.dispatchTouchEvent",{"type":"touchMove","touchPoints":[{"x":110,"y":550,"id":1},{"x":295,"y":550,"id":2}]})
    session.send("Input.dispatchTouchEvent",{"type":"touchEnd","touchPoints":[]})
    after = board(page)["board"]
    assert len(after["nodes"]) == 1 and after["viewport"]["zoom"] > 1.3

    if page.evaluate("Boolean(document.modelContext?.getTools)"):
        result = page.evaluate("""async () => {
          const tools = await document.modelContext.getTools();
          const run = (name,input) => document.modelContext.executeTool(tools.find(t => t.name===name),input);
          const info = JSON.parse(await run('inspect_board',{}));
          return JSON.parse(await run('edit_board',{boardId:info.board.id,actions:[{op:'create_card',title:'Native tool'}]}));
        }""")
        assert len(result["createdCards"]) == 1
        assert board(page)["board"]["nodes"][-1]["title"] == "Native tool"
    context.close()


if __name__ == "__main__":
    dist = Path(__file__).resolve().parents[2] / "dist"
    with http.server.ThreadingHTTPServer(("127.0.0.1",0),functools.partial(Handler,directory=dist)) as server, sync_playwright() as pw:
        threading.Thread(target=server.serve_forever,daemon=True).start()
        browser = pw.chromium.launch(executable_path=os.getenv("WHITEBOARD_CHROMIUM"),args=["--enable-experimental-web-platform-features","--enable-features=WebMCP,WebMCPTesting"])
        page = browser.new_page(viewport={"width":1440,"height":900})
        page.set_default_timeout(5000)
        errors = []
        page.on("pageerror",lambda e: errors.append(str(e)))
        page.goto(f"http://127.0.0.1:{server.server_port}/app/")
        start_blank_board(page)
        drawing(page); spreadsheet(page); agents(page)
        touch_and_agent_tools(browser,page.url)
        assert not errors, errors
        browser.close()
