# Infinite Whiteboard

A local-first infinite canvas for arranging images, editable text, Markdown, timelines, groups, and connected ideas. All board data and uploaded files remain in the browser's IndexedDB storage.

## Run locally

Python 3 is the only requirement.

```bash
python3 start.py
```

The landing page opens at `http://127.0.0.1:8080`; the canvas is at `http://127.0.0.1:8080/app/`. Keep using the same browser and address so it can load the board saved in that browser profile.

## Core interactions

- Drop images, `.txt`, `.md`, or `.markdown` files exactly where they should appear.
- Drag empty canvas with the primary mouse button or one finger to pan. Scroll to pan, hold `Ctrl`/`Cmd` while scrolling to zoom around the pointer, or pinch with two fingers to pan and zoom together.
- Double-click, right-click, or long-press empty canvas space to create a card or era axis.
- Drag a card by its header. Ctrl/Cmd-click or Shift-click to change the selection. Drag the body or header of any selected card to move the whole selection together.
- Use the **Multi** tool on touch devices to tap several items into or out of a selection.
- Copy, cut, paste, or duplicate individual items, mixed selections, and complete groups. Internal connections between copied cards are retained. Paste a screenshot, plain text, or an HTTP(S) URL at the pointer or use **Paste here** from the canvas menu. URLs become editable link cards.
- Choose **Connect**, then drag from a card anchor onto another card.
- Select a card and click **+** in its header to add a linked text card below it.
- Select an image to reveal four resize handles and a rotation handle. Hold `Shift` while resizing to preserve its aspect ratio or while rotating to snap to 15° increments.
- Select cards and choose **Group** or press `Ctrl/Cmd+G`.
- Drag selected cards with alignment snapping and live guides. Hold `Alt` to bypass snapping. Board settings can also enable dot-grid and axis-tick snapping.
- Use **Arrange** or the multi-selection inspector to align edges or centers, distribute equal gaps, or auto-layout a selection as a grid, row, or column.
- Bring cards forward or send them backward with the context menu or `[` and `]` shortcuts.
- Lock or hide cards, frames, axes, and paths. Open **Layers** to find, unlock, or restore items that cannot be clicked on the canvas. Full board backups retain hidden items. Captures and visible-content exports omit them.
- Frames are resizable sections. They can contain other frames, switch between content-fit and fixed sizing, and collapse without deleting their nested content.
- Choose **Navigate** to save named views or selection areas. Use **Sel** in the zoom controls or press `2` to zoom to the current selection.
- Click or drag anywhere on the minimap to recenter the visible canvas.
- Select a path to change its color and line pattern. Drag its round source handle or square destination handle to any position along a card edge. Drop it on a different card to reconnect it. Open connection properties for precise endpoint positions, labels, arrows, and routing.
- Use the multi-selection inspector to apply categories, tags, frame membership, color, locks, and visibility to many cards at once.
- Era axes now support categorical eras and numeric ranges. Attach a card from its inspector, choose an era or value, and the card will follow axis movement and scale changes. Cards dropped directly on a tick can attach automatically. Arrange tools preserve a card’s axis value while changing its perpendicular offset. Select **Detach from axis** in the inspector to move it freely.
- Use the inspector to edit descriptions, categories, tags, groups, dimensions, and text. Markdown cards open a full editor with visual and source modes, formatting controls, tables, task lists, quotes, code blocks, links, and keyboard formatting shortcuts.
- Choose **Capture**, then drag across a region to download a PNG automatically.
- Open **Export ZIP** and choose **Back up board** for the complete board and its original assets. Choose **Export visible content** to omit hidden items and the contents of collapsed frames.
- Open **Boards** to create, switch, duplicate, archive, or delete local boards. Restore an exported ZIP as a new board, merge it into the current board, or replace the current board.
- Open **Boards → History** to create checkpoints or restore automatically persisted earlier versions after a browser restart.
- Choose **Find** or press `Ctrl/Cmd+K` to search text, Markdown, descriptions, tags, categories, groups, axes, and connection labels, then jump directly to a result.
- Open **Settings** to switch all board connections between curved and straight paths.
- Right-click or long-press an item, group, axis, or connection for its context menu.
- Pinch with two fingers to zoom and pan. Touch targets and transform handles enlarge automatically on coarse-pointer devices.
- A popover tour appears on first use without obscuring the board. Replay it at any time from **Settings → Replay tutorial**.

## Keyboard shortcuts

| Key | Action |
| --- | --- |
| `V` | Select tool |
| `M` | Touch-friendly multi-select tool |
| `H` | Pan tool |
| `C` | Connect tool |
| `N` | Create item |
| `U` | Upload assets |
| `A` | Add era axis |
| `P` | Capture area |
| `G` | Group selected cards |
| `Ctrl/Cmd+click` | Add or remove an item from the selection |
| `Ctrl/Cmd+A` | Select all |
| `Ctrl/Cmd+C / X / V` | Copy / cut / paste |
| `Ctrl/Cmd+D` | Duplicate selection |
| `Ctrl/Cmd+G` | Group selection |
| `Ctrl/Cmd+Shift+G` | Ungroup selection |
| `Ctrl/Cmd+K` | Add a link in the Markdown editor; otherwise find board content |
| `Ctrl/Cmd+B / I` | Bold / italic in the Markdown editor |
| `Space` + drag | Temporarily pan |
| `Delete` | Delete selection |
| `Enter` | Edit the selected text or Markdown card |
| `Arrow keys` | Move selection by 1px (`Shift` for 10px) |
| `Ctrl/Cmd+Z` | Undo |
| `Ctrl/Cmd+Shift+Z` | Redo |
| `+ / -` | Zoom in / out |
| `1 / 2` | Reset to 100% / zoom to selection |
| `0` | Fit board |
| `[ / ]` | Send backward / bring forward (`Shift` sends to back/front) |
| `L / B` | Open Layers / navigation bookmarks |
| `S / E` | Settings / export ZIP |
| `?` | Open the full keyboard and touch reference |

## Checks

Run the regression checks with:

```bash
node --test tests/*.test.mjs
```

To run the touch regression against Chromium, install Python Playwright and its Chromium browser, then run `python tests/browser/canvas_gestures.py`. Set `WHITEBOARD_CHROMIUM` to use an existing Chromium executable.

## Data and privacy

The application has no backend, analytics, remote fonts, CDN dependencies, or external API calls. Clearing site data for `127.0.0.1:8080` also clears locally stored boards and assets. Export a ZIP before clearing browser data or moving to another machine.

## Architecture

The UI and domain behavior are separated into small modules for canvas navigation, nodes, paths, groups, axes, persistence, imports, screenshots, exports, Markdown rendering, and shared dialogs/toasts. Every JavaScript file is kept below 500 lines.
