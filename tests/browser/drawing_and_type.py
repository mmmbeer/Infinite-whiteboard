"""Exercise freehand smoothing, point-by-point paths, canvas headings, and curved labels."""
import functools
import http.server
import os
import threading
from pathlib import Path
from playwright.sync_api import expect, sync_playwright
from canvas_gestures import Handler, start_blank_board
from drawing_import_agents import board, draw_pen


def check_drawing(page):
    draw = page.get_by_role("button", name="Draw", exact=True)
    draw.click()
    panel = page.get_by_role("group", name="Drawing tools")
    expect(panel.get_by_role("button")).to_have_count(10)
    expect(panel).to_be_visible()
    assert panel.bounding_box()["x"] >= draw.bounding_box()["x"] + draw.bounding_box()["width"]
    slider = panel.get_by_role("slider")
    slider.fill("75")
    panel.get_by_role("button", name="Freehand").click()
    draw_pen(page.context.new_cdp_session(page), [(310,240),(325,250),(333,225),(350,260),(363,227),(380,259)])
    stroke = board(page)["board"]["nodes"][-1]
    assert stroke["smoothing"] == 75
    smooth = page.locator(".drawing-line").get_attribute("d")
    assert "Q" in smooth
    page.locator("#inspector [data-field=smoothing]").fill("0")
    assert "Q" not in page.locator(".drawing-line").get_attribute("d")
    assert board(page)["board"]["nodes"][-1]["points"] == stroke["points"]
    page.get_by_role("button", name="Undo", exact=True).click()
    expect(page.locator(".drawing-line")).to_have_attribute("d", smooth)

    draw.click()
    panel.get_by_role("button", name="Path", exact=True).click()
    for xy in [(280,430),(355,375),(455,435)]:
        page.mouse.click(*xy)
    expect(page.get_by_role("button", name="Finish path")).to_be_visible()
    page.keyboard.press("Enter")
    path = board(page)["board"]["nodes"][-1]
    assert path["shape"] == "path" and len(path["points"]) == 3
    expect(page.locator("#finish-drawing")).to_be_hidden()
    page.mouse.click(300,280)
    page.mouse.click(375,300)
    page.keyboard.press("Escape")
    expect(page.locator(".drawing-preview")).to_have_count(0)
    assert len(board(page)["board"]["nodes"]) == 2


def check_type(page):
    page.keyboard.press("t")
    page.mouse.click(185,110)
    editor = page.get_by_role("textbox", name="Edit free text")
    expect(editor).to_be_focused()
    editor.press_sequentially("Field notes")
    editor.press("Shift+Enter")
    editor.press_sequentially("December")
    editor.press("Enter")
    svg = page.locator(".lettering")
    expect(svg.locator("tspan")).to_have_text(["Field notes", "December"])
    font = page.get_by_role("combobox", name="Font", exact=True)
    assert font.locator("option").count() == 26
    font.select_option("Pacifico")
    page.get_by_label("Font size", exact=True).fill("56")
    page.get_by_label("Alignment", exact=True).select_option("center")
    page.get_by_label("Weight", exact=True).select_option("true")
    page.get_by_label("Style", exact=True).select_option("true")
    expect(svg.locator("text")).to_have_attribute("text-anchor", "middle")
    assert "Pacifico" in svg.locator("text").evaluate("(el) => getComputedStyle(el).fontFamily")
    assert page.evaluate("""async () => {
      const {fontFamilies} = await import('/js/free-text.js');
      return (await Promise.all(fontFamilies.map(async name =>
        (await document.fonts.load('18px "' + name + '"')).length))).every(count => count > 0);
    }""")
    node = board(page)["board"]["nodes"][-1]
    assert node["type"] == "free-text" and node["fontSize"] == 56 and node["italic"] and node["bold"]
    svg.dblclick()
    expect(editor).to_have_value("Field notes\nDecember")
    editor.fill("Discarded edit")
    editor.press("Escape")
    assert board(page)["board"]["nodes"][-1]["content"] == "Field notes\nDecember"
    svg.dblclick()
    editor.fill("Research")
    editor.press("Enter")
    expect(svg).to_have_text("Research")
    pixels = page.evaluate("""async () => {
      const n = infiniteWhiteboard.inspectBoard().board.nodes.at(-1);
      const {renderRegion} = await import('/js/screenshot.js');
      const img = await createImageBitmap(await renderRegion(n, {scale:1}));
      const c=document.createElement('canvas'); c.width=img.width; c.height=img.height;
      const ctx=c.getContext('2d'); ctx.drawImage(img,0,0);
      return ctx.getImageData(0,0,c.width,c.height).data.filter((v,i)=> i%4===0 && v>215).length;
    }""")
    assert pixels > 150
    page.mouse.click(575,190)
    page.evaluate("""() => {
      const transfer = new DataTransfer(); transfer.setData("text/plain","Meeting note");
      document.querySelector("#viewport").dispatchEvent(new ClipboardEvent("paste", {bubbles:true,clipboardData:transfer}));
    }""")
    expect(page.locator(".node-text").filter(has_text="Meeting note")).to_have_count(1)
    assert board(page)["board"]["nodes"][-1]["type"] == "text"
    page.evaluate("async () => (await import('/js/state.js')).flushBoardSave()")
    page.reload()
    expect(svg).to_have_text("Research")
    heading = next(n for n in board(page)["board"]["nodes"] if n["type"] == "free-text")
    assert heading["fontFamily"] == "Pacifico" and heading["bold"]


def check_path_text(page):
    # Seed a reversed connector, then edit through its actual toolbar and inspector.
    page.evaluate("""async () => {
      const {state,newNode,commit,flushBoardSave} = await import('/js/state.js');
      const {newEdge} = await import('/js/connections.js');
      Object.assign(state.board, {viewport:{x:0,y:0,zoom:1}, groups:[], axes:[],
        nodes:[newNode({id:'a',x:760,y:130,w:100,h:80}),newNode({id:'b',x:150,y:430,w:100,h:80})],
        edges:[{...newEdge('a','b','w','e'),id:'route',connectionType:'curved',color:'#00eeba'}]});
      commit('fixture',false); await flushBoardSave();
    }""")
    page.reload()
    line = page.locator(".edge-hit")
    xy = line.evaluate("""p => {
      const m = p.getPointAtLength(p.getTotalLength()/2).matrixTransform(p.getScreenCTM());
      return [m.x,m.y];
    }""")
    page.mouse.click(*xy)
    page.get_by_role("button", name="Edit path text").click()
    page.get_by_label("Text on connection").fill("Flows to review")
    page.get_by_role("button",name="Apply",exact=True).click()
    text_path = page.locator(".edge-label textPath")
    expect(text_path).to_have_text("Flows to review")
    expect(text_path).to_have_attribute("startOffset", "50%")
    assert text_path.evaluate("(t) => getComputedStyle(t).fill") == "rgb(0, 238, 186)"
    assert text_path.evaluate("""t => {
      const p=document.querySelector(t.getAttribute('href')), len=p.getTotalLength();
      const real=document.querySelector('.edge-hit'), a=p.getPointAtLength(len/2), b=real.getPointAtLength(real.getTotalLength()/2);
      return Math.hypot(a.x-b.x,a.y-b.y)<0.15 && p.getPointAtLength(len/2+1).x>p.getPointAtLength(len/2-1).x &&
        Math.abs(t.getRotationOfChar(0)-t.getRotationOfChar(t.getNumberOfChars()-1))>.01;
    }""")
    # Compare captures with and without the label. Only count additional glyphs in the path color.
    pixels = page.evaluate("""async () => {
      const {state} = await import('/js/state.js'), {renderRegion}=await import('/js/screenshot.js');
      const edge=state.board.edges[0], label=edge.label;
      const colorPixels=async () => {
        const bitmap=await createImageBitmap(await renderRegion({x:310,y:175,w:390,h:285},{scale:2}));
        const c=document.createElement('canvas'); c.width=bitmap.width; c.height=bitmap.height;
        const ctx=c.getContext('2d'); ctx.drawImage(bitmap,0,0); bitmap.close();
        const d=ctx.getImageData(0,0,c.width,c.height).data;
        return d.filter((v,i)=> i%4===0 && v<20 && d[i+1]>210 && d[i+2]>158).length;
      };
      const withText=await colorPixels(); edge.label='';
      try {return withText-await colorPixels();} finally {edge.label=label;}
    }""")
    assert pixels > 100, pixels
    page.locator('#inspector [data-field=label]').fill("Review")
    expect(text_path).to_have_text("Review")
    for route in ["straight","orthogonal","curved"]:
        page.locator('#inspector [data-field=connectionType]').select_option(route)
        expect(text_path).to_have_text("Review")
        assert text_path.evaluate("t => t.getNumberOfChars() === 6 && t.getBBox().width > 0")


def check_touch(browser,url):
    page=browser.new_page(viewport={"width":390,"height":844},is_mobile=True,has_touch=True)
    page.goto(url); start_blank_board(page)
    page.get_by_role("button",name="Draw",exact=True).tap()
    page.get_by_role("button",name="Path",exact=True).tap()
    for xy in [(125,240),(220,280),(260,210)]:
        page.touchscreen.tap(*xy)
    page.get_by_role("button",name="Finish path").tap()
    assert board(page)["board"]["nodes"][-1]["shape"] == "path"
    page.get_by_role("button",name="Free text",exact=True).tap()
    page.touchscreen.tap(100,400)
    editor=page.get_by_role("textbox",name="Edit free text")
    expect(editor).to_be_focused()
    editor.fill("Touch heading"); editor.press("Enter")
    expect(page.locator(".lettering")).to_have_text("Touch heading")
    page.close()


if __name__ == "__main__":
    dist = Path(__file__).resolve().parents[2] / "dist"
    with http.server.ThreadingHTTPServer(("127.0.0.1",0),functools.partial(Handler,directory=dist)) as server, sync_playwright() as pw:
        threading.Thread(target=server.serve_forever,daemon=True).start()
        browser=pw.chromium.launch(executable_path=os.getenv("WHITEBOARD_CHROMIUM"))
        page=browser.new_page(viewport={"width":1440,"height":900})
        page.set_default_timeout(5000)
        errors=[]; page.on("pageerror",lambda exc: errors.append(str(exc)))
        url=f"http://127.0.0.1:{server.server_port}/app/"
        page.goto(url); start_blank_board(page)
        check_drawing(page); check_type(page); check_path_text(page); check_touch(browser,url)
        assert not errors,errors
        browser.close()
