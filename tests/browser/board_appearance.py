"""Exercise board styling, path inheritance, branch drag and cleanup in the distribution."""
import functools
import http.server
import os
import threading
from pathlib import Path

from playwright.sync_api import expect, sync_playwright

from canvas_gestures import Handler, point, touch_drag


def positions(page):
    return page.evaluate("""async () => (await import('/js/state.js')).state.board.nodes.map(n => [n.x, n.y])""")


def seed(page, url):
    page.goto(url)
    page.locator('[data-tutorial-skip]').click()
    page.evaluate("""async () => {
        const {state, newNode, commit, flushBoardSave} = await import('/js/state.js');
        const {newEdge} = await import('/js/connections.js');
        const {assetDb} = await import('/js/database.js');
        const bitmap = document.createElement('canvas');
        bitmap.width = 60; bitmap.height = 30;
        const ctx = bitmap.getContext('2d');
        ctx.fillStyle = '#ec3232'; ctx.fillRect(12, 0, 36, 30);
        await assetDb.put({id:'img', blob: await new Promise(done => bitmap.toBlob(done))});
        Object.assign(state.board, {
          viewport:{x:0, y:0, zoom:1},
          nodes:[[100,130],[195,280],[140,440],[480,325]].map(([x,y],i) =>
            newNode({id:'n'+i, title:'Card '+i, x,y,w:150,h:90})),
          edges:[newEdge('n0','n1','s','n'),newEdge('n1','n2','s','n'),newEdge('n0','n3','s','n')]
        });
        Object.assign(state.board.nodes[3], {type:'image',assetId:'img'});
        state.board.settings.snapEnabled=false;
        commit('seed', false); await flushBoardSave();
    }""")
    page.reload()


def drag(page, locator, dx, dy):
    x, y = point(locator)
    page.mouse.move(x,y)
    page.mouse.down()
    page.mouse.move(x + dx, y + dy, steps=8)
    page.mouse.up()


def desktop(page, url):
    seed(page, url)
    root = page.locator('[data-id=n0].board-node')
    image = page.locator('[data-id=n3].board-node')
    sheet = page.locator('#inspector')
    page.get_by_label('Open board settings').click()
    settings = page.get_by_role('dialog', name='Board settings')
    expect(settings.locator('[data-board-palette] option')).to_have_count(20)
    expect(settings.locator('[data-node-style] option')).to_have_count(8)
    settings.get_by_label('Board palette').select_option('lagoon')
    palette = settings.locator('.palette-strip i').evaluate_all("nodes => nodes.map(n => n.style.background)")
    assert len(set(palette)) == 9
    settings.get_by_label('Default node style').select_option('note')
    settings.get_by_label('Default connection type').select_option('orthogonal')
    settings.get_by_role('button', name='Save settings').click()
    expect(root).to_have_attribute('data-style','note')
    expect(page.locator('.edge')).to_have_count(3)
    assert all(' C ' not in d for d in page.locator('.edge').evaluate_all("ps => ps.map(p => p.getAttribute('d'))"))
    image.locator('.node-title').click()
    sheet.get_by_label('Node style').select_option('frameless')
    page.mouse.click(735,540)
    expect(image.locator('.node-bar')).to_be_hidden()
    expect(image.locator('img')).to_have_css('object-fit','contain')
    assert page.evaluate("""async () => {
        const {renderRegion} = await import('/js/screenshot.js');
        const blob = await renderRegion({x:480,y:325,w:150,h:90},{scale:1});
        const img = await createImageBitmap(blob);
        const c = document.createElement('canvas'); c.width=150;c.height=90;
        const ctx=c.getContext('2d');ctx.drawImage(img,0,0);
        const pixel=(x,y)=>Array.from(ctx.getImageData(x,y,1,1).data).slice(0,3);
        return pixel(75,40).join() === '236,50,50' && pixel(10,10).join() === '32,38,35';
    }""")
    root.locator('.node-title').click()
    colors = sheet.locator('[data-swatch]')
    expect(colors).to_have_count(9)
    colors.nth(3).click()
    expect(colors.nth(3)).to_have_attribute('aria-pressed','true')
    sheet.get_by_label('Custom color').fill('#d8ff64')
    page.evaluate("""async () => (await import('/js/state.js')).flushBoardSave()""")
    page.reload()
    expect(root).to_have_css('--node-color','#d8ff64')
    expect(image).to_have_attribute('data-style','frameless')
    before = positions(page)
    drag(page,root.locator('.node-title'),20,10)
    assert positions(page) == [[before[0][0]+20,before[0][1]+10], *before[1:]]
    page.keyboard.press('Control+z')
    drag(page,root.get_by_label('Move branch'),30,-10)
    assert positions(page) == [[x+30,y-10] for x,y in before]
    expect(page.locator('.board-node.selected')).to_have_count(1)
    page.keyboard.press('Control+z')
    assert positions(page) == before
    sheet.get_by_label('Clean up children').click()
    cleaned = positions(page)
    assert cleaned[0] == before[0] and cleaned[2] == before[2]
    assert cleaned[1][1] == cleaned[3][1] and cleaned[1][0]+150 < cleaned[3][0]
    page.keyboard.press('Control+z')
    assert positions(page) == before

    # Hit the path through the canvas to exercise both property surfaces.
    edge = page.locator('.edge-hit').first
    x, y = edge.evaluate("""p => {
        const q=p.getPointAtLength(p.getTotalLength()/2).matrixTransform(p.getScreenCTM());
        return [q.x,q.y];
    }""")
    page.mouse.click(x,y)
    toolbar = page.locator('#path-tools')
    expect(toolbar.locator('[data-swatch]')).to_have_count(9)
    toolbar.locator('[data-swatch]').nth(4).click()
    expect(sheet.locator('[data-swatch]').nth(4)).to_have_attribute('aria-pressed','true')
    sheet.get_by_label('Path',exact=True).select_option('curved')
    assert ' C ' in page.locator('.edge.selected').get_attribute('d')
    sheet.get_by_label('Path',exact=True).select_option('inherit')
    assert ' C ' not in page.locator('.edge.selected').get_attribute('d')


def mobile(page, session, url):
    seed(page, url)
    root = page.locator('[data-id=n0].board-node')
    root.locator('.node-title').tap()
    before = positions(page)
    x,y = point(root.get_by_label('Move branch'))
    touch_drag(session,(x,y),(x+28,y+24))
    assert positions(page) == [[x+28,y+24] for x,y in before]
    expect(page.locator('.board-node.selected')).to_have_count(1)


if __name__ == '__main__':
    dist = Path(__file__).resolve().parents[2] / 'dist'
    with http.server.ThreadingHTTPServer(('127.0.0.1',0), functools.partial(Handler,directory=dist)) as server:
        threading.Thread(target=server.serve_forever,daemon=True).start()
        url = f'http://127.0.0.1:{server.server_port}/app/'
        with sync_playwright() as pw:
            browser = pw.chromium.launch(executable_path=os.getenv('WHITEBOARD_CHROMIUM'))
            desktop(browser.new_page(viewport={'width':1300,'height':820}), url)
            context = browser.new_context(viewport={'width':414,'height':820},has_touch=True,is_mobile=True)
            page = context.new_page()
            mobile(page,context.new_cdp_session(page),url)
            browser.close()
