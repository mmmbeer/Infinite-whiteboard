"""Drag mixed canvas elements and whole layers in the desktop and touch inspectors."""
import functools
import http.server
import os
import re
from pathlib import Path
import threading

from playwright.sync_api import expect, sync_playwright
from canvas_gestures import Handler, point, start_blank_board, touch_drag


def setup(page, url):
    page.goto(url)
    start_blank_board(page)
    page.evaluate("""async () => {
      const {state,newNode,commit,flushBoardSave} = await import('/js/state.js');
      const {newEdge} = await import('/js/connections.js');
      const b = state.board;
      b.viewport = { x:68, y:80, zoom:1 };
      const card = (id,x,y,w,h) => newNode({id,title:id,x,y,w,h});
      b.nodes = [card('West',0,200,100,80),card('East',490,200,100,80),
        card('Cover',205,170,150,140),card('Note',205,170,150,140)];
      b.edges = [{...newEdge('West','East'),id:'path',connectionType:'straight',color:'#ff0000'}];
      b.axes = [{id:'axis',x:0,y:400,length:600,orientation:'x',mode:'number',label:'Scale'}];
      b.groups = [{id:'group',title:'Frame',x:140,y:130,w:280,h:240,manualSize:true}];
      // This data predates named layers.
      delete b.layers; delete b.activeLayerId;
      commit('fixture',false); await flushBoardSave();
    }""")
    page.reload()
    page.locator('#layers-btn').click()
    expect(page.locator('#inspector[data-layers]')).to_be_visible()
    expect(page.get_by_role('dialog')).to_have_count(0)


def layers(page):
    return page.evaluate("async () => (await import('/js/state.js')).state.board.layers")


def drag(page, source, target, fraction=.5):
    x,y = point(source)
    tx,ty = point(target, .6, fraction)
    page.mouse.move(x,y)
    page.mouse.down()
    page.mouse.move(tx,ty,steps=8)
    page.mouse.up()


def top_item(page):
    return page.evaluate("""() => {
      const p=document.querySelector('[data-id="Note"]').getBoundingClientRect();
      const hit=document.elementFromPoint(p.x+60,p.y+70);
      return hit.closest('[data-edge]')?.dataset.edge || hit.closest('[data-id]')?.dataset.id;
    }""")


def capture_pixel(page):
    return page.evaluate("""async () => {
      const {renderRegion} = await import('/js/screenshot.js');
      const image = await createImageBitmap(await renderRegion({x:264,y:239,w:3,h:3},{scale:1}));
      const c = document.createElement('canvas').getContext('2d');
      c.drawImage(image,0,0); image.close();
      return [...c.getImageData(1,1,1,1).data];
    }""")


def desktop(page, url):
    setup(page, url)
    panel = page.locator('#inspector')
    assert layers(page)[0]['items'] == ['axis','group','path','West','East','Cover','Note']
    assert top_item(page) == 'Note'
    before = capture_pixel(page)
    panel.get_by_role('button', name='Add layer').click()
    panel.get_by_role('textbox', name='Layer name').fill('Annotations')
    panel.get_by_role('textbox', name='Layer name').press('Enter')
    target = panel.locator('.layer-heading').filter(has=page.get_by_role('button', name='Annotations', exact=True))
    drag(page, panel.locator('[data-grip="path"]'), target)
    assert layers(page)[1]['items'] == ['path']
    assert top_item(page) == 'path', top_item(page)
    assert capture_pixel(page) == [255,0,0,255]
    page.keyboard.press('Control+z')
    assert layers(page)[1]['items'] == [] and top_item(page) == 'Note'
    assert capture_pixel(page) == before
    page.keyboard.press('Control+Shift+z')
    assert top_item(page) == 'path'
    base = panel.locator('[data-layer-id="layer_default"]')
    drag(page, target.locator('[data-grip]'), base, .9)
    assert [layer['name'] for layer in layers(page)] == ['Annotations','Layer 1']
    assert top_item(page) == 'Note'
    # Reorder within one layer, then move across layers to a particular row.
    drag(page, panel.locator('[data-grip="Cover"]'), panel.locator('[data-item-id="Note"]'), .15)
    assert layers(page)[1]['items'][-1] == 'Cover'
    assert top_item(page) == 'Cover'
    drag(page, panel.locator('[data-grip="Cover"]'), panel.locator('[data-item-id="path"]'), .85)
    assert layers(page)[0]['items'] == ['Cover','path']
    panel.locator('[data-grip="Cover"]').focus()
    page.keyboard.press('ArrowUp')
    assert layers(page)[0]['items'] == ['path','Cover']
    page.keyboard.press('ArrowRight')
    assert layers(page)[1]['items'][-1] == 'Cover'
    panel.locator('[data-layer-lock="Cover"]').click()
    expect(panel.locator('[data-grip="Cover"]')).to_be_disabled()
    panel.locator('[data-layer-lock="Cover"]').click()
    panel.locator('[data-layer-hide="Cover"]').click()
    expect(page.locator('.board-node[data-id="Cover"]')).to_have_count(0)
    panel.locator('[data-layer-focus="Cover"]').click()
    expect(page.locator('.board-node[data-id="Cover"]')).to_have_class(re.compile('selected'))
    expect(panel.locator('.layers-inspector')).to_be_visible()
    panel.locator('[data-layer-focus="Note"]').click(modifiers=["Control"])
    expect(panel.locator('.layer-row.selected')).to_have_count(2)
    # Drag the selected row label while preserving the relative order of both cards.
    drag(page,panel.locator('[data-layer-focus="Note"]'),target)
    assert layers(page)[0]['items'][-2:] == ['Note','Cover']
    assert all(key not in layers(page)[1]['items'] for key in ['Note','Cover'])
    # New items use the chosen layer. Full backup/restore retains mixed ordering.
    expected = page.evaluate("""async () => {
      const {state,addNode,flushBoardSave} = await import('/js/state.js');
      const {createBoardArchive} = await import('/js/exporter.js');
      const {readBoardBackup,applyBoardBackup} = await import('/js/restore.js');
      addNode({id:'new-note',title:'New note'});
      await flushBoardSave();
      const layers=structuredClone(state.board.layers);
      const file = await createBoardArchive(false, null);
      const result = await applyBoardBackup(await readBoardBackup(file),'new');
      if (JSON.stringify(layers)!==JSON.stringify(result.board.layers)) throw Error('Lost layer order in backup');
      return layers;
    }""")
    assert 'new-note' in expected[0]['items']
    page.reload()
    expect(page.locator('.board-node[data-id="new-note"]')).to_be_visible()
    page.locator('#viewport').focus()
    page.keyboard.press('l')
    expect(panel.locator('.layers-inspector')).to_be_visible()
    assert layers(page) == expected
    page.evaluate("""async () => {
      const {state,newNode,commit} = await import('/js/state.js');
      for (let i=0; i<100; i++) state.board.nodes.push(newNode({title:'Note '+i}));
      commit('fixtures',false);
    }""")
    page.locator('#layers-btn').click()
    page.locator('#layers-btn').click()
    assert panel.locator('.layer-sections').evaluate("el => {el.scrollTop=80; return el.scrollTop===80}")
    expect(panel.get_by_role('heading',name='Layers')).to_be_in_viewport()
    panel.get_by_role('button', name='Close layers').click()
    expect(panel.locator('.layers-inspector')).to_have_count(0)


def mobile(browser, url):
    context = browser.new_context(viewport={'width':390,'height':844},is_mobile=True,has_touch=True)
    page = context.new_page()
    errors = []
    page.on("pageerror",lambda error: errors.append(str(error)))
    setup(page,url)
    panel = page.locator('#inspector')
    panel.get_by_role('button',name='Add layer').tap()
    panel.get_by_role('textbox',name='Layer name').press('Enter')
    top = panel.locator('.layer-heading').first
    touch_drag(context.new_cdp_session(page),point(panel.locator('[data-grip="Note"]')),point(top))
    assert layers(page)[1]['items'] == ['Note']
    assert panel.evaluate('el => el.scrollWidth === el.clientWidth')
    assert not errors, errors
    context.close()


if __name__ == '__main__':
    path = Path(__file__).resolve().parents[2] / 'dist'
    with http.server.ThreadingHTTPServer(('127.0.0.1',0),functools.partial(Handler,directory=path)) as server, sync_playwright() as pw:
        threading.Thread(target=server.serve_forever,daemon=True).start()
        browser = pw.chromium.launch(executable_path=os.getenv('WHITEBOARD_CHROMIUM'))
        page = browser.new_page(viewport={'width':1350,'height':850})
        errors=[]
        page.on('pageerror',lambda error: errors.append(str(error)))
        url = f'http://127.0.0.1:{server.server_port}/app/'
        desktop(page,url)
        mobile(browser,url)
        assert not errors, errors
        browser.close()
