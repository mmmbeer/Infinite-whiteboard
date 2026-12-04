"""Exercise board styling, path inheritance, branch drag and cleanup in the distribution."""
import functools
import http.server
import math
import os
import re
import threading
from pathlib import Path

from playwright.sync_api import expect, sync_playwright

from canvas_gestures import start_blank_board, Handler, point, touch_drag


def positions(page):
    return page.evaluate("""async () => (await import('/js/state.js')).state.board.nodes.map(n => [n.x, n.y])""")


def seed(page, url):
    page.goto(url)
    start_blank_board(page)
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
    expect(page.locator('.board-node[data-id="n0"]')).to_be_visible()


def drag(page, locator, dx, dy):
    x, y = point(locator)
    page.mouse.move(x,y)
    page.mouse.down()
    page.mouse.move(x + dx, y + dy, steps=8)
    page.mouse.up()


def check_size_fields(sheet):
    centers = []
    for name in ('Width', 'Height'):
        control = sheet.get_by_role('spinbutton', name=name, exact=True)
        label = control.locator('..').locator('span').bounding_box()
        box = control.bounding_box()
        assert label['x'] + label['width'] <= box['x']
        center = box['y'] + box['height'] / 2
        assert abs(center - label['y'] - label['height'] / 2) <= 1
        assert box['width'] <= 95
        centers.append(center)
    assert abs(centers[0] - centers[1]) <= 1


def check_compact_fields(sheet):
    errors = sheet.locator('.compact-inspector').evaluate("""panel => {
      const errors = [];
      for (const field of panel.querySelectorAll('.field')) {
        const control = field.querySelector(':scope > :is(input, select, textarea, .color-picker, .markdown-inspector-preview)');
        if (!control) continue;
        const range = document.createRange();
        range.selectNodeContents(field.firstChild);
        const label = range.getBoundingClientRect();
        const box = control.getBoundingClientRect();
        const name = field.firstChild.textContent.trim();
        if (control.matches('textarea, .markdown-inspector-preview')) {
          const section = field.closest('.property-section');
          if (label.bottom > box.top + 1 || field.parentElement !== section || box.width < field.clientWidth - 1)
            errors.push(name + ' needs its own full-width row');
        } else if (label.right > box.left + 1 || label.top >= box.bottom || label.bottom <= box.top) {
          errors.push(name + ' needs an inline label');
        }
      }
      if (panel.scrollWidth > panel.clientWidth) errors.push('horizontal overflow');
      return errors;
    }""")
    assert not errors, errors


def check_frame_styles(page):
    frame = page.locator('.group-box.selected')
    sheet = page.locator('#inspector')
    selector = sheet.get_by_role('group', name='Frame style')
    expect(selector.locator('input:checked')).to_have_value('classic')
    check_compact_fields(sheet)
    check_size_fields(sheet)
    expect(sheet.get_by_label('Sizing')).to_have_value('fit')
    width = sheet.get_by_label('Width', exact=True)
    width.fill(str(round(frame.bounding_box()['width']) + 20))
    expect(sheet.get_by_label('Sizing')).to_have_value('fixed')
    sheet.get_by_label('Sizing').select_option('fit')

    expected = {'classic': 'dashed', 'outline': 'solid', 'rounded': 'solid',
                'double': 'double', 'wash': 'none', 'label': 'none'}
    expect(selector.get_by_role('radio')).to_have_count(len(expected))
    original = frame.bounding_box()
    cards = positions(page)
    previews = set()
    for style, line in expected.items():
        selector.locator(f'input[value="{style}"]').check()
        expect(frame).to_have_attribute('data-frame-style', style)
        assert frame.evaluate("e => getComputedStyle(e, '::before').borderTopStyle") == line
        assert frame.bounding_box() == original
        previews.add(frame.evaluate("""async e => {
          const {state} = await import('/js/state.js');
          const {renderRegion} = await import('/js/screenshot.js');
          const f = state.board.groups.find(g => g.id === e.dataset.id);
          const image = await renderRegion({x:f.x-2,y:f.y-2,w:34,h:34}, {scale:2});
          const hash = await crypto.subtle.digest('SHA-256', await image.arrayBuffer());
          return Array.from(new Uint8Array(hash)).join(',');
        }"""))
    assert len(previews) == len(expected)
    assert positions(page) == cards
    page.locator('#undo-btn').click()
    expect(selector.locator('input:checked')).to_have_value('wash')
    page.locator('#redo-btn').click()
    expect(selector.locator('input:checked')).to_have_value('label')
    page.evaluate("async () => (await import('/js/state.js')).flushBoardSave()")
    page.reload()
    expect(page.locator('.group-box')).to_have_attribute('data-frame-style', 'label')


def desktop(page, url):
    seed(page, url)
    root = page.locator('[data-id=n0].board-node')
    image = page.locator('[data-id=n3].board-node')
    sheet = page.locator('#inspector')
    page.get_by_label('Open board settings').click()
    settings = sheet.locator('.board-inspector')
    expect(page.get_by_role('dialog')).to_have_count(0)
    expect(settings.locator("[data-setting='palette'] option")).to_have_count(20)
    expect(settings.locator("[data-setting='nodeStyle'] option")).to_have_count(8)
    distance = settings.get_by_label('Snap distance (px)')
    distance.fill('12')
    distance.press('Enter')
    assert page.evaluate("async () => (await import('/js/state.js')).state.board.settings.snapDistance") == 12
    settings.get_by_label('Board palette').select_option('lagoon')
    palette = settings.locator('.palette-strip i').evaluate_all("nodes => nodes.map(n => n.style.background)")
    assert len(set(palette)) == 9
    settings.get_by_label('Default node style').select_option('note')
    settings.get_by_label('Default connection type').select_option('orthogonal')
    page.locator('#undo-btn').click()
    expect(settings.get_by_label('Default connection type')).to_have_value('curved')
    page.locator('#redo-btn').click()
    expect(settings.get_by_label('Default connection type')).to_have_value('orthogonal')
    expect(root).to_have_attribute('data-style','note')
    expect(page.locator('.edge')).to_have_count(3)
    assert all(' C ' not in d for d in page.locator('.edge').evaluate_all("ps => ps.map(p => p.getAttribute('d'))"))
    image.locator('.node-title').click()
    expect(settings).to_have_count(0)
    page.keyboard.press('s')
    expect(settings).to_be_visible()
    expect(image).to_have_class(re.compile('selected'))
    page.keyboard.press('s')
    expect(settings).to_have_count(0)
    page.keyboard.press('s')
    page.keyboard.press('Escape')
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

    root.locator('.node-title').click()
    membership = sheet.get_by_role('combobox', name='Group card in frame')
    expect(membership).to_have_count(0)
    check_size_fields(sheet)
    sheet.get_by_label('Width', exact=True).fill('176')
    sheet.get_by_label('Height', exact=True).fill('115')
    expect(root).to_have_css('width', '176px')
    expect(root).to_have_css('height', '115px')
    sheet.get_by_role('button', name='Create frame around card').click()
    frame_id = page.locator('.group-box.selected').get_attribute('data-id')
    check_frame_styles(page)
    other = page.locator('.board-node[data-id=n1]')
    other.locator('.node-title').click()
    expect(membership).to_have_value('')
    membership.select_option(frame_id)
    expect(membership).to_have_value(frame_id)
    frame = page.locator('.group-box')
    frame.get_by_label('Collapse frame').click()
    expect(other).to_be_hidden()
    frame.get_by_label('Expand frame').click()
    other.locator('.node-title').click()
    membership.select_option(label='Ungrouped')
    expect(membership).to_have_value('')
    frame.get_by_label('Collapse frame').click()
    expect(other).to_be_visible()


def rotate(page, card, degrees, session=None, cancel=False):
    handle = card.get_by_role('button', name='Rotate card', exact=True)
    start = point(handle)
    assert handle.evaluate("""h => {
      const r = h.getBoundingClientRect();
      return document.elementFromPoint(r.x+r.width/2, r.y+r.height/2) === h;
    }""")
    cx, cy = point(card)
    dx, dy = start[0]-cx, start[1]-cy
    a = math.radians(degrees)
    end = [cx + dx*math.cos(a) - dy*math.sin(a), cy + dx*math.sin(a) + dy*math.cos(a)]
    if session:
        touch_drag(session, start, end)
    else:
        page.mouse.move(*start)
        page.mouse.down()
        page.mouse.move(*end, steps=5)
        if cancel:
            page.keyboard.press('Escape')
        page.mouse.up()


def card_transforms(page, url):
    seed(page, url)
    page.evaluate("""async () => {
      const {state, newNode, commit, flushBoardSave} = await import('/js/state.js');
      const {nodeStyles} = await import('/js/appearance.js');
      const types = ['text', 'markdown', 'link', 'image'];
      state.board.nodes = nodeStyles.map(([nodeStyle], i) => newNode({
        id:'card'+i, nodeStyle, type:types[i%4], title:nodeStyle, assetId:'img',
        x:120+(i%4)*190, y:145+Math.floor(i/4)*190, w:150, h:80
      }));
      state.board.edges = [];
      state.board.axes = [{id:'axis', mode:'date', orientation:'x', x:120,y:480,length:540,
        label:'Schedule', startDate:'2026-01-01',endDate:'2026-01-31',lanes:[{id:'lane',name:'Events'}]}];
      state.board.nodes.push(newNode({id:'date', axisBinding:{
        axisId:'axis',laneId:'lane',value:'2026-01-05',endDate:'2026-01-12'
      }, w:150, h:80}));
      commit('seed rotations', false); await flushBoardSave();
    }""")
    page.reload()

    def read(card_id):
        return page.evaluate("""async id => (await import('/js/state.js')).getNode(id)""", card_id)

    ids = [f'card{i}' for i in range(8)] + ['date']
    corners = ['nw', 'ne', 'se', 'sw']
    for i, card_id in enumerate(ids):
        card = page.locator(f'.board-node[data-id="{card_id}"]')
        card.locator('.node-body').click(position={'x':12, 'y':12})
        check_compact_fields(page.locator('#inspector'))
        before = read(card_id)
        rotate(page, card, 23)
        after = read(card_id)
        assert abs(after['rotation'] - 23) < 1, (card_id, after['rotation'])
        assert {**after, 'rotation': 0} == before
        if card_id == 'date':
            expect(card.locator('[data-stretch=end]')).to_be_visible()
        handles = card.locator('.resize-handle:visible')
        expect(handles).to_have_count(4)
        assert handles.evaluate_all("""hs => hs.every(h => {
            const r = h.getBoundingClientRect();
            return document.elementFromPoint(r.x+r.width/2,r.y+r.height/2) === h;
        })"""), card_id
        corner = corners[i % 4]
        handle = card.locator(f'[data-resize="{corner}"]')
        opposite = card.locator(f'[data-resize="{corners[(i + 2) % 4]}"]')
        fixed = point(opposite)
        sx = -1 if 'w' in corner else 1
        sy = -1 if 'n' in corner else 1
        angle = math.radians(after['rotation'])
        dx = 35*sx*math.cos(angle) - 20*sy*math.sin(angle)
        dy = 35*sx*math.sin(angle) + 20*sy*math.cos(angle)
        drag(page, handle, dx, dy)
        resized = read(card_id)
        assert abs(resized['h'] - after['h'] - 20) < 2
        assert resized['rotation'] == after['rotation']
        if card_id == 'date':
            assert resized['w'] == after['w']
            assert {**resized['axisBinding'], 'baseH': after['h']} == after['axisBinding']
            for grip in card.locator('.date-grip:visible').all():
                assert grip.evaluate("""h => { const r = h.getBoundingClientRect();
                    return document.elementFromPoint(r.x+r.width/2,r.y+r.height/2) === h; }""")
        else:
            assert abs(resized['w'] - after['w'] - 35) < 2
            assert math.dist(point(opposite), fixed) < 1
        page.keyboard.press('Control+z')
        assert read(card_id) == after
        page.keyboard.press('Control+Shift+z')
        assert read(card_id) == resized
        if i == 0:
            page.keyboard.down('Shift')
            drag(page, handle, -24, 5)
            page.keyboard.up('Shift')
            proportional = read(card_id)
            assert proportional['w'] != resized['w']
            assert math.isclose(proportional['w']/proportional['h'], resized['w']/resized['h'])
            start = point(handle)
            page.mouse.move(*start)
            page.mouse.down()
            page.mouse.move(start[0]+12,start[1]+20,steps=5)
            page.keyboard.press('Escape')
            page.mouse.up()
            assert read(card_id) == proportional
    card = page.locator('.board-node[data-id="date"]')
    original = read('date')['rotation']
    page.keyboard.down('Shift')
    rotate(page, card, 19)
    page.keyboard.up('Shift')
    assert read('date')['rotation'] == 45
    page.keyboard.press('Control+z')
    assert read('date')['rotation'] == original
    rotate(page, card, 47, cancel=True)
    assert read('date')['rotation'] == original
    page.keyboard.press('Control+Shift+z')
    assert read('date')['rotation'] == 45
    page.evaluate("""async () => (await import('/js/state.js')).flushBoardSave()""")
    page.reload()
    saved = read('date')
    assert saved['rotation'] == 45 and saved['h'] == resized['h']


def mobile(page, session, url):
    seed(page, url)
    root = page.locator('[data-id=n0].board-node')
    page.get_by_label('Open board settings').tap()
    settings = page.locator('#inspector .board-inspector')
    expect(settings).to_be_visible()
    expect(page.get_by_role('dialog')).to_have_count(0)
    assert settings.locator('.inspector-head').evaluate("""h => {
        const r = h.getBoundingClientRect();
        return h.contains(document.elementFromPoint(r.left + 12, r.top + r.height / 2));
    }""")
    settings.get_by_label('Snap to dot grid').check()
    assert settings.evaluate("el => el.scrollWidth <= el.clientWidth")
    settings.get_by_role('button', name='Close board settings').tap()
    page.get_by_label('Open board settings').tap()
    expect(settings.get_by_label('Snap to dot grid')).to_be_checked()
    settings.get_by_label('Snap to dot grid').uncheck()
    settings.get_by_role('button', name='Close board settings').tap()
    root.locator('.node-title').tap()
    page.get_by_role('button', name='Open inspector').tap()
    dialog = page.get_by_role('dialog', name='Item properties')
    check_size_fields(dialog)
    check_compact_fields(dialog)
    control = dialog.get_by_label('Height', exact=True)
    assert control.bounding_box()['height'] >= 40
    control.fill('135')
    expect(root).to_have_css('height', '135px')
    control.fill('90')
    dialog.get_by_role('button', name='Close', exact=True).tap()
    before = positions(page)
    x,y = point(root.get_by_label('Move branch'))
    touch_drag(session,(x,y),(x+28,y+24))
    assert positions(page) == [[x+28,y+24] for x,y in before]
    expect(page.locator('.board-node.selected')).to_have_count(1)
    rotate(page, root, 27, session=session)
    angle = page.evaluate("""async () => (await import('/js/state.js')).getNode('n0').rotation""")
    assert abs(angle - 27) < 1, angle
    corner = point(root.locator('[data-resize=se]'))
    touch_drag(session, corner, (corner[0]+17, corner[1]+36))
    width, height = page.evaluate("""async () => {
        const n = (await import('/js/state.js')).getNode('n0'); return [n.w, n.h];
    }""")
    assert width > 175 and height > 110, (width, height)
    page.evaluate("async () => (await import('/js/state.js')).flushBoardSave()")
    page.reload()
    root.locator('.node-title').tap()
    page.get_by_role('button', name='Open inspector').tap()
    dialog.get_by_role('button', name='Create frame around card').tap()
    radio = dialog.get_by_role('radio', name='Double border')
    radio.tap()
    expect(page.locator('.group-box.selected')).to_have_attribute('data-frame-style', 'double')
    check_size_fields(dialog)
    check_compact_fields(dialog)



if __name__ == '__main__':
    dist = Path(__file__).resolve().parents[2] / 'dist'
    with http.server.ThreadingHTTPServer(('127.0.0.1',0), functools.partial(Handler,directory=dist)) as server:
        threading.Thread(target=server.serve_forever,daemon=True).start()
        url = f'http://127.0.0.1:{server.server_port}/app/'
        with sync_playwright() as pw:
            browser = pw.chromium.launch(executable_path=os.getenv('WHITEBOARD_CHROMIUM'))
            desktop(browser.new_page(viewport={'width':1300,'height':820}), url)
            card_transforms(browser.new_page(viewport={'width':1300,'height':820}), url)
            context = browser.new_context(viewport={'width':414,'height':820},has_touch=True,is_mobile=True)
            page = context.new_page()
            mobile(page,context.new_cdp_session(page),url)
            browser.close()
