"""Exercise desktop selection, shared transforms, anchor snapping, and the inspector."""
import functools
import http.server
import math
import os
import threading
from pathlib import Path

from playwright.sync_api import expect, sync_playwright

from canvas_gestures import start_blank_board, Handler, point


def drag(page, start, end, button="left"):
    page.mouse.move(*start)
    page.mouse.down(button=button)
    page.mouse.move(*end, steps=8)
    page.mouse.up(button=button)


def board(page):
    return page.evaluate("async () => (await import('/js/state.js')).state.board")


def close(a, b):
    return math.isclose(a, b, abs_tol=0.05)


def late_context_menu(target):
    # Windows can dispatch contextmenu after pointerup, targeting the newly opened UI.
    return target.evaluate("""el => !el.dispatchEvent(new MouseEvent('contextmenu', {
        bubbles: true, cancelable: true, button: 2
    }))""")


def check_context_event_order(page, card):
    # Synthesizing the two OS event orders lets one test runner cover both.
    # A pointerup without a cancelable contextmenu must never show the app menu.
    seen = card.evaluate("""el => {
        const {left, top} = el.getBoundingClientRect();
        const init = {bubbles:true, cancelable:true, button:2,
            pointerId:23, pointerType:'mouse', clientX:left+2, clientY:top+2};
        const pointer = type => el.dispatchEvent(new PointerEvent(type, init));
        const menu = cancelable => !el.dispatchEvent(new MouseEvent('contextmenu', {...init, cancelable}));
        const count = () => document.querySelectorAll('.context-menu').length;
        pointer('pointerdown'); pointer('pointerup');
        const released = count();
        const uncancelable = menu(false);
        const untouched = count();
        const canceled = menu(true);
        return {released, uncancelable, untouched, canceled, opened:count()};
    }""")
    assert seen == dict(released=0, uncancelable=False, untouched=0, canceled=True, opened=1), seen
    page.keyboard.press('Escape')
    early = card.evaluate("""el => {
        const init = {bubbles:true, cancelable:true, button:2, pointerId:23, pointerType:'mouse'};
        el.dispatchEvent(new PointerEvent('pointerdown', init));
        const canceled = !el.dispatchEvent(new MouseEvent('contextmenu', init));
        const pressed = document.querySelectorAll('.context-menu').length;
        el.dispatchEvent(new PointerEvent('pointerup', init));
        return {canceled, pressed, released:document.querySelectorAll('.context-menu').length};
    }""")
    assert early == dict(canceled=True, pressed=0, released=1), early
    page.keyboard.press('Escape')


def check(page):
    start_blank_board(page)
    page.evaluate("""async () => {
        const {state, newNode, commit, flushBoardSave} = await import('/js/state.js');
        const {newEdge} = await import('/js/connections.js');
        Object.assign(state.board, {viewport:{x:0,y:0,zoom:1}, groups:[], axes:[],
          nodes:[newNode({id:'a', x:185, y:155, w:140, h:90, title:'Research'}),
                 newNode({id:'b', x:420, y:190, w:150, h:100, title:'Draft'}),
                 newNode({id:'c', x:720, y:340, w:200, h:120, rotation:25, title:'Review'})],
          edges:[{...newEdge('b','c'),id:'bc'}]});
        commit('seed',false); await flushBoardSave();
    }""")
    page.reload()
    a = page.locator('.board-node[data-id="a"]')
    b = page.locator('.board-node[data-id="b"]')
    sheet = page.locator('#inspector')
    expect(a).to_be_visible()
    check_context_event_order(page, a.locator(".node-title"))
    drag(page, (150, 155), (595, 368))
    expect(page.locator('.board-node.selected')).to_have_count(2)
    assert board(page)['viewport']['x'] == 0
    b.locator('.node-title').click(modifiers=['Control'])
    expect(page.locator('.board-node.selected')).to_have_count(1)
    b.locator('.node-title').click(modifiers=['Control'])
    expect(page.locator('.board-node.selected')).to_have_count(2)
    assert sheet.locator('.inspector-tool').evaluate_all("""bs => bs.every(b =>
        b.title && b.getAttribute('aria-label') && b.querySelector('svg use')?.getBBox().width > 0)""")
    assert sheet.evaluate('e => e.scrollHeight <= e.clientHeight + 1 && e.scrollWidth === e.clientWidth')
    expect(sheet.get_by_role('button', name='Equal horizontal spacing')).to_be_disabled()
    page.mouse.click(650, 460)
    expect(sheet).to_be_hidden()
    drag(page, (150, 155), (595, 368))
    start = point(a.locator('.node-title'))
    end = (start[0]+32, start[1]+20)
    drag(page, start, end, "right")
    assert board(page)['viewport'] == {'x':32, 'y':20, 'zoom':1}
    expect(page.locator('.board-node.selected')).to_have_count(2)
    expect(page.locator('.context-menu,.modal')).to_have_count(0)
    drag(page, end, start, "right")
    a.locator('.node-title').click(button="right")
    menu = page.get_by_role('menu')
    expect(menu.get_by_role('menuitem', name='Duplicate')).to_be_visible()
    assert late_context_menu(menu.get_by_role('menuitem').first), 'native item menu escaped cancellation'
    expect(menu).to_have_count(1)
    page.keyboard.press('Escape')
    page.mouse.click(660, 510, button='right')
    canvas_menu = page.get_by_role('menu', name='Canvas actions')
    expect(canvas_menu.get_by_role('menuitem', name='Text card', exact=True)).to_be_focused()
    expect(canvas_menu.get_by_role('menuitem')).to_have_count(9)
    expect(page.get_by_role('dialog')).to_have_count(0)
    assert late_context_menu(canvas_menu), 'native canvas menu escaped cancellation'
    expect(canvas_menu).to_have_count(1)
    page.keyboard.press('ArrowDown')
    expect(canvas_menu.get_by_role('menuitem', name='Markdown card')).to_be_focused()
    page.keyboard.press('Escape')
    expect(canvas_menu).to_have_count(0)
    # A delayed contextmenu after panning must also be consumed without opening a menu.
    drag(page, start, end, 'right')
    assert late_context_menu(page.locator('#viewport'))
    expect(page.locator('.modal,.context-menu')).to_have_count(0)
    drag(page, end, start, 'right')
    field = sheet.locator('input').first
    field.click(button='right')
    assert not late_context_menu(field), 'inspector fields need native editing commands'

    page.mouse.click(650, 460)
    drag(page, (150, 155), (595, 368))
    handle = page.locator('[data-transform="se"]')
    corner = point(handle)
    before = board(page)['nodes']
    page.mouse.move(*corner)
    page.mouse.down()
    page.mouse.move(corner[0]+77, corner[1]+27, steps=5)
    page.keyboard.press("Escape")
    page.mouse.up()
    assert board(page)['nodes'] == before
    drag(page, corner, (corner[0]+77, corner[1]+27))
    after = board(page)['nodes']
    assert close(after[0]['w'], before[0]['w'] * 1.2) and close(after[1]['w'], before[1]['w'] * 1.2)
    assert close(after[0]['x'], before[0]['x']) and close(after[1]['x'], 185+(420-185)*1.2)
    page.keyboard.press('Control+z')
    assert board(page)['nodes'] == before

    # Nest the frame, rotate once, and verify both frames, cards, and the path endpoint follow.
    sheet.get_by_role('button', name='Group selection', exact=True).click()
    sheet.get_by_role('button', name='Wrap in a new frame', exact=True).click()
    groups = board(page)['groups']
    before = board(page)['nodes']
    assert len(groups) == 2
    box = page.locator('#selection-transform').bounding_box()
    cx, cy = box['x'] + box['width']/2, box['y'] + box['height']/2
    rotation = point(page.locator('[data-transform="rotate"]'))
    page.keyboard.down("Shift")
    drag(page, rotation, (cx + cy-rotation[1], cy))
    page.keyboard.up("Shift")
    result = board(page)
    assert all(close(item['rotation'], 90) for item in [*result['groups'], *result['nodes'][:2]])
    assert result['nodes'][2] == before[2]
    assert close(result['groups'][-1]['w'], groups[-1]['w'])
    assert close(result['groups'][-1]['h'], groups[-1]['h'])
    page.keyboard.press('Control+z')
    assert board(page)['nodes'] == before
    expect(handle).to_be_visible()
    corner = point(handle)
    drag(page, corner, (corner[0]+52, corner[1]+28))
    resized = board(page)
    ratio = resized['groups'][-1]['w']/groups[-1]['w']
    assert ratio > 1.05 and close(resized['nodes'][0]['w'], before[0]['w']*ratio)
    assert close(resized['groups'][0]['w'], groups[0]['w']*ratio)
    page.keyboard.press('Control+z')

    page.mouse.click(660, 510)
    path = page.locator('.edge-hit')
    midpoint = path.evaluate("""p => {const q=p.getPointAtLength(p.getTotalLength()/2).matrixTransform(p.getScreenCTM());return [q.x,q.y]}""")
    page.mouse.click(*midpoint)
    end_handle = page.locator('[data-path-end="to"]')

    def anchor(offset):
        return page.evaluate("""async v => {
          const {state} = await import('/js/state.js');
          const {anchorPoint} = await import('/js/path-geometry.js');
          const p=anchorPoint(state.board.nodes[2],'n',v);
          const r=document.querySelector('#viewport').getBoundingClientRect();
          return [r.left+p.x,r.top+p.y];
        }""", offset)

    drag(page, point(end_handle), anchor(.525))
    edge = board(page)['edges'][0]
    assert edge['toAnchor'] == 'n' and edge['toOffset'] == .5, edge
    page.keyboard.down("Control")
    drag(page, point(end_handle), anchor(.525))
    page.keyboard.up("Control")
    assert abs(board(page)['edges'][0]['toOffset'] - .525) < .005
    drag(page, point(end_handle), anchor(.98))
    assert board(page)['edges'][0]['toOffset'] == 1

    page.set_viewport_size({'width':390, 'height':740})
    page.get_by_role('button', name='Open inspector').click()
    dialog = page.get_by_role('dialog')
    expect(dialog.get_by_label('Source', exact=True)).to_be_visible()
    assert dialog.evaluate('e => e.scrollWidth === e.clientWidth')
    dialog.get_by_role('button', name='Close', exact=True).click()

    page.set_viewport_size({'width':1440, 'height':800})
    check_canvas_creation(page)


def check_canvas_creation(page):
    # Pan and zoom, then use a lower corner to exercise viewport clamping and world placement.
    drag(page, (665, 520), (700, 545), 'right')
    expect(page.get_by_role('menu')).to_have_count(0)
    page.keyboard.press('=')
    click = (840, 710)
    viewport = page.locator('#viewport').bounding_box()
    view = board(page)['viewport']
    x = (click[0] - viewport['x'] - view['x']) / view['zoom']
    y = (click[1] - viewport['y'] - view['y']) / view['zoom']
    page.mouse.click(*click, button='right')
    menu = page.get_by_role('menu', name='Canvas actions')
    expect(menu).to_be_visible()
    bounds = menu.bounding_box()
    assert close(bounds['x'], click[0]) and bounds['y'] <= click[1]
    assert bounds['y'] + bounds['height'] <= page.viewport_size['height']
    before = len(board(page)['groups'])
    menu.get_by_role('menuitem', name='Empty frame').click()
    expect(menu).to_have_count(0)
    groups = board(page)['groups']
    assert len(groups) == before + 1
    assert close(groups[-1]['x'], x) and close(groups[-1]['y'], y)

    page.mouse.click(575, 585, button='right')
    expect(menu).to_be_visible()
    page.mouse.click(555, 565)
    expect(menu).to_have_count(0)
    page.mouse.dblclick(555, 565)
    expect(page.get_by_role('dialog', name='Create on board')).to_be_visible()
    page.keyboard.press('Escape')


def check_move_modifiers(page):
    page.evaluate("""async () => {
        const {state,newNode,commit,flushBoardSave} = await import('/js/state.js');
        Object.assign(state.board, {viewport:{x:35,y:22,zoom:1.25}, groups:[], axes:[], edges:[],
            nodes:[newNode({id:'first',x:103,y:137,w:100,h:70}), newNode({id:'second',x:408,y:241,w:100,h:70})]});
        Object.assign(state.board.settings, {snapEnabled:true, gridSnap:true, gridSize:40});
        commit('modifier fixture',false); await flushBoardSave();
    }""")
    page.reload()
    first = page.locator('[data-id="first"] .node-title')
    second = page.locator('[data-id="second"] .node-title')
    first.click(); second.click(modifiers=['Control'])
    start = point(first)
    def positions():
        return [(n['x'],n['y']) for n in board(page)['nodes']]
    def raw(x, y):
        return math.isclose(x, y, abs_tol=1.0)
    initial = positions()

    # Shift latches the initial axis; crossing the diagonal cannot flip it mid-drag.
    page.mouse.move(*start); page.keyboard.down('Shift'); page.mouse.down()
    page.mouse.move(start[0]+15,start[1]+2)
    page.mouse.move(start[0]+57,start[1]+126)
    snapped = positions()
    assert snapped == [(160,137),(465,241)], snapped
    # Releasing modifiers updates the preview even when the mouse is stationary.
    page.keyboard.down('Control')
    unconstrained_x = positions()
    assert raw(unconstrained_x[0][0],103+57/1.25) and unconstrained_x[0][1] == 137
    assert page.locator('.alignment-guide').count() == 0
    page.keyboard.up('Control')
    assert positions() == snapped
    page.keyboard.down('Control'); page.keyboard.up('Shift')
    free = positions()
    assert raw(free[0][0],103+57/1.25) and raw(free[0][1],137+126/1.25)
    assert raw(free[1][0]-free[0][0],305) and raw(free[1][1]-free[0][1],104)
    page.keyboard.down('Shift')
    assert positions()[0][0] == 103 and raw(positions()[0][1],free[0][1])
    page.keyboard.press('Escape'); page.mouse.up()
    page.keyboard.up('Shift'); page.keyboard.up('Control')
    assert positions() == initial

    start = point(first)
    page.mouse.move(*start); page.mouse.down(); page.keyboard.down('Control')
    page.mouse.move(start[0]+31,start[1]+19); page.mouse.up(); page.keyboard.up('Control')
    final = positions()
    assert raw(final[0][0],103+31/1.25) and raw(final[0][1],137+19/1.25)
    page.get_by_role('button',name='Undo',exact=True).click()
    assert positions() == initial


if __name__ == '__main__':
    dist = Path(__file__).resolve().parents[2] / 'dist'
    with http.server.ThreadingHTTPServer(('127.0.0.1', 0), functools.partial(Handler, directory=dist)) as server:
        threading.Thread(target=server.serve_forever, daemon=True).start()
        with sync_playwright() as pw:
            browser = pw.chromium.launch(executable_path=os.getenv('WHITEBOARD_CHROMIUM'))
            page = browser.new_page(viewport={'width':1440, 'height':800})
            errors = []
            page.on('pageerror', lambda error: errors.append(str(error)))
            page.set_default_timeout(5000)
            page.goto(f'http://127.0.0.1:{server.server_port}/app/')
            check(page)
            check_move_modifiers(page)
            assert not errors, errors
            browser.close()
