"""Benchmark the distribution build. Pass --dist to compare another checkout."""
import argparse
import functools
import http.server
import json
import os
import statistics
import threading
from pathlib import Path
from playwright.sync_api import sync_playwright
from canvas_gestures import start_blank_board


class QuietHandler(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *args):
        pass


SEED = """async () => {
  const {boardDb, assetDb, historyDb} = await import('/js/database.js');
  const {emptyBoard, newNode} = await import('/js/state.js');
  const board = emptyBoard('benchmark', 'Image benchmark');
  board.viewport = {x: 90, y: 70, zoom: 1};
  const tile = document.createElement('canvas');
  tile.width = 192; tile.height = 128;
  const ctx = tile.getContext('2d');
  for (let i = 0; i < 1000; i++) {
    const assetId = 'asset-' + i;
    ctx.fillStyle = 'hsl(' + (i * 47 % 360) + ' 60% 36%)';
    ctx.fillRect(0, 0, 192, 128);
    ctx.fillStyle = 'white'; ctx.font = '28px sans-serif';
    ctx.fillText(String(i), 20, 70);
    const blob = await new Promise(resolve => tile.toBlob(resolve, 'image/png'));
    await assetDb.put({id: assetId, blob});
    board.nodes.push(newNode({id: 'n' + i, assetId, type:'image', title:'Image '+i,
      x:i % 40 * 248, y:Math.floor(i / 40)*194, w:210, h:160}));
  }
  await boardDb.put(board);
  await historyDb.put({id:board.id, past:Array.from({length:12}, (_,i) => ({
    id:'h'+i, reason:'Edit', board:structuredClone(board)
  })), future:[]});
  localStorage.setItem('infinite-whiteboard-current-board', board.id);
}"""

MEASURE = """async () => {
  const frame = () => new Promise(resolve => requestAnimationFrame(resolve));
  const header = document.querySelector('[data-id="n0"] .node-bar');
  const rect = header.getBoundingClientRect();
  const x = rect.left + 50, y = rect.top + 12;
  const pointer = (target,type,dx,dy) => target.dispatchEvent(new PointerEvent(type,{
    bubbles:true, cancelable:true, pointerType:'mouse', pointerId:1,
    button:0, buttons:type==='pointerup'?0:1, clientX:x+dx, clientY:y+dy
  }));
  const start = performance.now();
  pointer(header,'pointerdown',0,0);
  for (let i=1;i<=12;i++) {
    pointer(document,'pointermove',i*5,i*2); await frame();
  }
  pointer(document,'pointerup',60,24); await frame(); await frame();
  const drag = performance.now()-start;
  const zoomStart = performance.now();
  for(let i=0;i<8;i++) {
    document.querySelector(i<4?'#zoom-in':'#zoom-out').click(); await frame();
  }
  await frame();
  return {drag, zoom: performance.now()-zoomStart,
    mounted:document.querySelectorAll('.board-node').length};
}"""

def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--dist', type=Path, default=Path(__file__).resolve().parents[2] / 'dist')
    parser.add_argument('--runs', type=int, default=5)
    args = parser.parse_args()
    handler = functools.partial(QuietHandler, directory=args.dist)
    with http.server.ThreadingHTTPServer(('127.0.0.1', 0), handler) as server, sync_playwright() as pw:
        threading.Thread(target=server.serve_forever, daemon=True).start()
        browser = pw.chromium.launch(executable_path=os.getenv('WHITEBOARD_CHROMIUM'))
        page = browser.new_page(viewport={'width': 1440, 'height': 900})
        page.goto(f'http://127.0.0.1:{server.server_port}/app/')
        start_blank_board(page)
        page.evaluate(SEED)
        results = []
        for _ in range(args.runs):
            # Keep each sample independent, including its original history depth.
            page.evaluate("""async () => {
              const {boardDb, historyDb} = await import('/js/database.js');
              const board = await boardDb.get('benchmark');
              board.nodes[0].x=0; board.nodes[0].y=0;
              board.viewport={x:90,y:70,zoom:1};
              const history = await historyDb.get(board.id);
              history.past=history.past.slice(0,12);
              await historyDb.put(history); await boardDb.put(board);
            }""")
            page.reload(wait_until='domcontentloaded')
            opened = page.evaluate("""async () => {
              const frame = () => new Promise(r => requestAnimationFrame(r));
              while (!document.querySelector('[data-id="n0"] img')) await frame();
              const visible = [...document.querySelectorAll('.node-image')].filter(img=>{
                const r=img.getBoundingClientRect();
                return r.right>0 && r.bottom>0 && r.top<innerHeight && r.left<innerWidth;
              });
              while (!visible.every(img=>img.complete && img.naturalWidth)) await frame();
              await frame(); await frame();
              return performance.now();
            }""")
            result = page.evaluate(MEASURE)
            results.append({'open':opened, **result})
            page.wait_for_timeout(750)
        print(json.dumps({'chromium':browser.version, 'samples':results,
                          'median':{k:round(statistics.median(r[k] for r in results),1)
                                    for k in results[0]}}, indent=2))
        browser.close()


if __name__ == '__main__':
    main()
