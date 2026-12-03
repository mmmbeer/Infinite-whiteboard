"""Exercise template persistence, icon editing, routed paths and board backups in dist."""
import functools
import http.server
import os
import threading
from pathlib import Path

from playwright.sync_api import expect, sync_playwright
from canvas_gestures import Handler, point, touch_drag


def pick(page, name):
    page.locator('#inspector [data-choose-icon]').click()
    dialog = page.get_by_role('dialog', name='Choose icon')
    dialog.get_by_role('searchbox').fill(name)
    dialog.get_by_role('button', name=name, exact=True).first.click()


def save_template(page, name):
    page.locator('#inspector [data-save-template]').click()
    dialog = page.get_by_role('dialog', name='Save as template')
    dialog.get_by_role('textbox').fill(name)
    dialog.get_by_role('button', name='Save', exact=True).click()
    expect(page.locator('.toast').filter(has_text=name)).to_be_visible()


def check(page, url):
    page.goto(url)
    page.locator('[data-tutorial-skip]').click()
    page.evaluate("""async () => {
      const {state,newNode,commit,flushBoardSave} = await import('/js/state.js');
      const {assetDb} = await import('/js/database.js');
      const {newEdge} = await import('/js/connections.js');
      const bitmap = document.createElement('canvas');
      bitmap.width=16; bitmap.height=16;
      bitmap.getContext('2d').fillRect(0,0,16,16);
      await assetDb.put({id:'asset', type:'image/png', name:'test.png', blob:await new Promise(r=>bitmap.toBlob(r))});
      state.board.viewport={x:0,y:0,zoom:1};
      state.board.settings.connectionType='orthogonal';
      state.board.nodes=[
        newNode({id:'a',title:'Entry',x:110,y:200,w:130,h:70,groupId:'outer'}),
        newNode({id:'b',title:'Art',type:'image',assetId:'asset',x:550,y:200,w:130,h:70,groupId:'inner'}),
        newNode({id:'c',title:'Obstacle',x:310,y:200,w:100,h:70})];
      state.board.groups=[{id:'outer',title:'Encounter',x:76,y:140,w:730,h:270,manualSize:true},
                          {id:'inner',title:'Nested',x:520,y:168,w:190,h:140,parentId:'outer',manualSize:true}];
      state.board.edges=[{...newEdge('a','b'),id:'edge'}];
      commit('seed',false); await flushBoardSave();
    }""")
    page.reload()
    card = page.locator('.board-node[data-id=a]')
    expect(card.locator('.board-glyph')).to_have_count(0)
    card.locator('.node-title').click()
    pick(page, 'Star')
    expect(card.locator('.node-bar .board-glyph')).to_be_visible()
    page.locator('#inspector [data-choose-icon]').click()
    page.get_by_role('button', name='No icon', exact=True).click()
    expect(card.locator('.board-glyph')).to_have_count(0)
    pick(page, 'Star')
    save_template(page, 'Entry card')
    edge = page.locator('[data-edge=edge] .edge-hit')
    x,y = edge.evaluate("""p => {
      const pt=p.getPointAtLength(p.getTotalLength()/2).matrixTransform(p.getScreenCTM());
      return [pt.x,pt.y];
    }""")
    page.mouse.click(x,y)
    plus = page.locator('[data-kind=insert]').first
    sx,sy = point(plus)
    page.mouse.move(sx,sy); page.mouse.down()
    page.mouse.move(sx+15,sy-90,steps=8); page.mouse.up()
    pin = page.locator('[data-kind=pin]').first
    expect(pin).to_be_visible()
    assert abs(point(pin)[1]-sy+90) < 2
    px,py=point(pin)
    page.mouse.move(px,py); page.mouse.down()
    page.mouse.move(px-20,py+12,steps=5); page.mouse.up()
    assert abs(point(pin)[0]-px+20) < 2
    page.locator('#inspector [data-add-pin]').click()
    expect(page.locator('[data-kind=pin]')).to_have_count(2)
    page.locator('#inspector [data-remove-pin="1"]').click()
    expect(page.locator('[data-kind=pin]')).to_have_count(1)
    pin.focus(); page.keyboard.press('Delete')
    expect(pin).to_have_count(0)
    page.keyboard.press('Control+z')
    outer = page.locator('.group-box[data-id=outer]')
    outer.locator('.group-heading').click()
    pick(page,'Castle')
    expect(outer.locator('.board-glyph')).to_be_visible()
    save_template(page,'Nested encounter')
    page.evaluate("""async () => {
      const s=await import('/js/state.js');
      const from=s.state.board.id;
      await s.createBoard('Destination'); await s.deleteBoard(from);
      if (await (await import('/js/database.js')).assetDb.get('asset')) throw Error('Fixture did not delete original');
    }""")
    page.reload()
    def insert(name):
        page.locator('#create-fab').click()
        page.get_by_role('dialog',name='Create on board').locator('[data-create=template]').click()
        dialog=page.get_by_role('dialog',name='Templates',exact=True)
        dialog.get_by_role('button',name=name+' ',exact=False).first.click()
        expect(dialog).to_have_count(0)
    insert('Nested encounter')
    expect(page.locator('.group-box')).to_have_count(2)
    expect(page.locator('.board-node')).to_have_count(2)
    expect(page.locator('.group-box.selected')).to_have_count(1)
    expect(page.locator('.board-node img')).to_have_js_property('naturalWidth',16)
    page.evaluate("""async () => {
      const s=await import('/js/state.js'); const b=s.state.board;
      const [outer,inner]=b.groups;
      const edge=b.edges[0];
      if (inner.parentId!==outer.id || outer.icon!=='maki-castle' || b.nodes[0].icon!=='general-star'
        || edge.from!==b.nodes[0].id || edge.to!==b.nodes[1].id || edge.waypoints.length!==1) throw Error('Lost template attributes');
      const {createBoardArchive}=await import('/js/exporter.js');
      const {readBoardBackup}=await import('/js/restore.js');
      const {renderRegion,boardBounds}=await import('/js/screenshot.js');
      const preview=await renderRegion(boardBounds(),{scale:.5});
      const archive=await createBoardArchive(false,Promise.resolve(preview));
      const restored=await readBoardBackup(new File([archive],'test.zip'));
      if (!preview?.size || restored.assets.length!==1 || restored.board.nodes[0].icon!==b.nodes[0].icon
        || JSON.stringify(restored.board.edges[0].waypoints)!==JSON.stringify(edge.waypoints)) throw Error('Backup lost template contents');
      await s.flushBoardSave();
    }""")
    page.keyboard.press('Control+z')
    expect(page.locator('.board-node')).to_have_count(0)
    page.keyboard.press('Control+Shift+z')
    expect(page.locator('.board-node')).to_have_count(2)
    page.reload()
    insert('Entry card')
    expect(page.locator('.board-node')).to_have_count(3)
    expect(page.locator('.board-node.selected .node-bar .board-glyph')).to_be_visible()


def check_touch(browser,url):
    context=browser.new_context(viewport={'width':390,'height':780}, has_touch=True, is_mobile=True)
    page=context.new_page()
    page.goto(url)
    page.locator('[data-tutorial-skip]').tap()
    page.evaluate("""async () => {
      const {state,newNode,commit,flushBoardSave}=await import('/js/state.js');
      const {newEdge}=await import('/js/connections.js');
      state.board.viewport={x:0,y:0,zoom:1};
      state.board.nodes=[newNode({id:'a',title:'One',x:75,y:175,w:82,h:66}),
        newNode({id:'b',title:'Two',x:240,y:310,w:85,h:66})];
      state.board.edges=[newEdge('a','b')];
      commit('seed',false); await flushBoardSave();
    }""")
    page.reload()
    edge=page.locator('.edge-hit')
    x,y=edge.evaluate("""p=>{const q=p.getPointAtLength(p.getTotalLength()/2).matrixTransform(p.getScreenCTM()); return [q.x,q.y]}""")
    page.touchscreen.tap(x,y)
    plus=page.locator('[data-kind=insert]').first
    sx,sy=point(plus)
    touch_drag(context.new_cdp_session(page),[sx,sy],[sx-22,sy+34])
    pin=page.locator('[data-kind=pin]').first
    expect(pin).to_be_visible()
    assert abs(point(pin)[0]-sx+22) < 2
    page.locator('.board-node[data-id=a] .node-title').tap()
    page.locator('#open-inspector').tap()
    dialog=page.get_by_role('dialog').last
    dialog.get_by_role('button',name='Choose icon').tap()
    picker=page.get_by_role('dialog',name='Choose icon')
    picker.get_by_role('searchbox').fill('Heart')
    picker.locator('[data-glyph=general-heart]').tap()
    expect(dialog.locator('[data-choose-icon]')).to_contain_text('Heart')
    context.close()


if __name__ == '__main__':
    dist=Path(__file__).resolve().parents[2]/'dist'
    handler=functools.partial(Handler,directory=dist)
    with http.server.ThreadingHTTPServer(('127.0.0.1',0),handler) as server, sync_playwright() as pw:
        threading.Thread(target=server.serve_forever,daemon=True).start()
        browser=pw.chromium.launch(executable_path=os.getenv('WHITEBOARD_CHROMIUM'))
        page=browser.new_page(viewport={'width':1440,'height':900})
        page.set_default_timeout(5000)
        errors=[]
        page.on('pageerror',lambda e: errors.append(str(e)))
        check(page,f'http://127.0.0.1:{server.server_port}/app/')
        check_touch(browser,f'http://127.0.0.1:{server.server_port}/app/')
        assert not errors, errors
        browser.close()
