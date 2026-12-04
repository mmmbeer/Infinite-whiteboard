# Infinite Whiteboard

A local-first infinite canvas for arranging images, editable text, Markdown, timelines, groups, and connected ideas. All board data and uploaded files remain in the browser's IndexedDB storage.

## Run locally

Python 3 is the only requirement.

```bash
python3 start.py
```

The landing page opens at `http://127.0.0.1:8080`; the canvas is at `http://127.0.0.1:8080/app/`. Keep using the same browser and address so it can load the board saved in that browser profile.

Before copying updated example files to `dist/`, run `python3 scripts/example_assets.py` to refresh the versioned viewer, script, and stylesheet URLs.

## Core interactions

- Drop images, text, Markdown, CSV, or TSV files at the intended canvas position.
- Open **Draw** (`D`) to choose Freehand, Path, Line, Arrow, or one of six shapes. Drag to draw. For a path, click or tap each corner, then choose **Finish path** or press Enter. Escape cancels. Adjust **Smoothing** before drawing or select an existing freehand stroke and adjust it in the inspector. Set smoothing to zero to restore the original stroke.
- Press `T` or choose **Free text**, click the canvas, and type a heading. Enter finishes, Shift+Enter starts another line, and double-click reopens the text. The inspector offers 26 locally hosted Google Fonts, size, alignment, bold, italic, and color. Pasting plain text onto the canvas creates a text note.
- Select a connection and choose **Edit path text** or type in its **Label** field. The label follows the middle of the route and uses the connection color on the canvas and in PNG captures.
- Left-drag empty canvas to box-select items. Click empty canvas to clear the selection. Right-drag to pan from anywhere on the canvas. On touch screens, pan with one finger. Scroll to pan, hold `Ctrl`/`Cmd` while scrolling to zoom around the pointer, or pinch with two fingers to pan and zoom together.
- Right-click or long-press empty canvas to open a menu at that spot. Choose a card, frame, ruler, axis, upload, or paste. Double-click empty canvas to open the full Create dialog.
- Drag a card by its header. Ctrl/Cmd-click or Shift-click to change the selection. Drag the body or header of any selected card to move the whole selection together.
- Use the **Multi** tool on touch devices to tap several items into or out of a selection.
- Copy, cut, paste, or duplicate individual items, mixed selections, and complete groups. Internal connections between copied cards are retained. Paste a screenshot, plain text, or an HTTP(S) URL at the pointer or use **Paste here** from the canvas menu. URLs become editable link cards.
- Select a card or frame and choose **Save as template** in its inspector or context menu. A frame template includes its nested frames, cards, original images, and connections between those cards. Choose **Create → Templates** on any local board to insert an independent copy. Right-click empty canvas and choose **Templates** to place it at that point. Delete saved templates from the same picker. Templates live in this browser profile and survive deletion of their source board. Board ZIPs include the copies placed on that board.
- Choose **Icon** in a card or frame inspector. Search the catalog or browse **General** and **Places and activities**. Choose **No icon** to clear it. New and existing items start without an icon. The 279 flat symbols come from the CC0 Kenney and Mapbox Maki collections and work offline. PNG captures and ZIP previews include the selected icons.
- Drag a card anchor onto another card to connect them. Release a new connector on empty canvas to create a linked text card at that point. One undo removes the new card and its connection.
- Select a skill and choose **Arrange as tree** to lay out its descendants below it. Select several cards to limit the layout to those cards. **Highlight prerequisites** traces incoming paths through every prerequisite. Choose **Clear prerequisites** or select a different card to clear the trace. Reversed arrows reverse the dependency, and two-way arrows work in both directions.
- Select a card and click **+** in its header to add a linked text card below it.
- Select a card and drag the round handle above it to rotate freely. Hold `Shift` to snap to 15° increments. Drag any of the four square corner handles to resize a card. Hold `Shift` to preserve its aspect ratio. On a calendar event, the dates set its length along the timeline. Use the separate date handles to change that span.
- Drag a corner of a multi-selection or frame to scale its cards together. Drag the round handle to rotate around the shared center. Hold Shift to rotate in 15° steps. Locked items and axis bindings retain their placement.
- Select cards and choose **Group selection** or press `Ctrl/Cmd+G`.
- Hold `Shift` while dragging a node to lock movement to the first horizontal or vertical direction. Hold `Ctrl` (or `Cmd` on Mac) to temporarily bypass alignment guides, the grid, and automatic axis attachment. Hold both for a straight, unsnapped move. You can press or release either key during the drag. Existing timeline bindings stay attached.
- Use **Arrange** or the multi-selection inspector to align edges or centers, distribute equal gaps, or auto-layout a selection as a grid, row, or column.
- Bring cards forward or send them backward with the context menu or `[` and `]` shortcuts.
- Lock or hide cards, frames, axes, and paths. Open **Layers** to find, unlock, or restore items that cannot be clicked on the canvas. Full board backups retain hidden items. Captures and visible-content exports omit them.
- Frames are resizable sections. Use **Group card in frame** in the card inspector to choose a containing frame. The card moves with that frame and hides when it collapses. Choose **Ungrouped** to remove the card from its frame. Frames can contain other frames, switch between content-fit and fixed sizing, and collapse without deleting their nested content.
- Select a frame by its title and use **Frame style** in the inspector to change its outline or fill. Each nested frame has its own style and color.
- Choose **Navigate** to save named views or selection areas. Use **Sel** in the zoom controls or press `2` to zoom to the current selection.
- Click or drag anywhere on the minimap to recenter the visible canvas.
- Select a path to change its color and line pattern. Drag its round source handle or square destination handle to any position along a card edge. Corners and edge midpoints snap when you get close. Hold Ctrl or Cmd while dragging for a free position on the edge. Drop it on a different card to reconnect it. Open connection properties for precise endpoint positions, labels, arrows, and routing.
- Select a connection. Click or drag the **+** on a segment to insert a waypoint. Drag a diamond to move it. Use **Waypoints** in the connection inspector to enter coordinates or remove a point. You can also focus a diamond and press Delete. Each edit is undoable.
- **Right angle** paths automatically route around other visible cards and follow your waypoints in order. Moving a card or collapsing its frame updates the route. **Straight** and **Curved** paths also follow waypoints. Moving both ends together carries their waypoints with them.
- Use the multi-selection inspector to apply categories, tags, frame membership, color, locks, and visibility to many cards at once.
- Check **Show timeline ruler** in **New board** to add the edge ruler to any template. It starts unchecked. Use **Ruler** on the tool rail to show it later or change its orientation, scale, spacing, and anchor.
- Right-click the edge ruler to **Edit ruler**, **Hide ruler**, or **Bookmark here**. A bookmark marks the clicked position on the ruler. Press `B` and choose its name to center that position at your current zoom, even when the ruler is hidden.
- Choose **Create (+) → Timeline ruler** to place a measuring ruler next to cards. Drag it to read another part of the board. When you move a card or frame, the rulers mark its center and show the date, stage, or numeric value there. Edit its label, length, and color in the inspector. Its ticks follow the canvas scale even when the edge ruler is hidden.
- For a calendar timeline with events and lanes, choose **Create (+) → Event timeline or custom axis**, select **Calendar dates**, enter the start and end dates, and name the lanes. Select the axis to add a milestone or event. Drag a card header to change its date or lane. Drag a square date handle to stretch an event, or enter exact dates in the inspector. Clear the end date to return to a milestone.
- To put an existing card on a timeline, use **Attach to axis** in the card inspector. The lane selector places related cards in parallel rows or columns. Rename lanes in the axis inspector. Removing a lane moves its cards to the first remaining lane.
- Era axes support categorical eras and numeric ranges. Attach a card from its inspector, choose an era or value, and the card will follow axis movement and scale changes. Cards dropped directly on a tick can attach automatically. Arrange tools preserve a card’s axis value while changing its perpendicular offset. Select **Detach from axis** in the inspector to move it freely.
- Use the inspector to edit descriptions, categories, tags, groups, dimensions, and text. Markdown cards open a full editor with visual and source modes, formatting controls, tables, task lists, quotes, code blocks, links, and keyboard formatting shortcuts.
- Choose **Capture**, then drag across a region to download a PNG automatically.
- Open **Boards → Export** and choose **Back up board** for the complete board and its original assets. Choose **Export visible content** to omit hidden items and the contents of collapsed frames.
- On your first visit, or from **Boards → New**, choose a blank canvas, an illustrated starter layout, or a saved card or frame template. Enter a title or keep the suggested one, then select **Create board**. Returning visits reopen your last board.
- Open **Layers** (`L`) for the right-side inspector. Use **Add layer** and click a layer name to make it active for new items. Drag a grip to reorder layers or items. Ctrl-click or Cmd-click item names to move a selection together. Drop an item on a layer heading to move it to the front of that layer. The top row draws in front. With a grip focused, Up/Down changes its order and Left/Right moves an item to an adjacent layer. Undo restores the previous arrangement.
- Open the **Boards** menu at the left of the header. Hover, click, or tap **Local** to switch boards. **Manage boards** opens the archive, duplicate, and delete controls. **Import** accepts board backups and files for the current board.
- Open **Boards → Local → Manage boards → History** to create checkpoints or restore automatically persisted earlier versions after a browser restart.
- Choose **Find** or press `Ctrl/Cmd+K` to search text, Markdown, descriptions, tags, categories, groups, axes, and connection labels, then jump directly to a result.
- Open **Board settings** from the toolbar or press **S**. The inspector applies edits as you make them. Select an object to inspect it, or close board settings to return to your selection. Choose one of 20 nine-color palettes. Card, frame, axis, and connection color controls show its swatches. Use **+** beside the swatches to pick a custom color.
- Choose a default node style in **Settings**. The card inspector can override it or restore **Board default**. **Frameless** shows the full image on the canvas, including transparency.
- Set the default connection type to **Curved**, **Right angle**, or **Straight**. Select a connection and change **Path** in its inspector to override the board setting.
- Drag the branch icon in a parent card’s header to move the parent and its connected descendants together. On touch screens, tap the parent first. Locked and timeline-bound cards keep their positions.
- Select a parent and choose **Clean up children** in its inspector or context menu. Children keep their order along each connection side and are spaced to clear other cards. The parent and deeper descendants stay in place. Undo restores the previous positions.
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
| `D` | Drawing tools |
| `T` | Free text |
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

## Spreadsheet import

Paste a cell range from Sheets or Excel onto the canvas, or open a CSV or TSV file with **Upload**. Review the preview, set the header checkbox, and map columns to **Title**, **Description**, **Tags**, **Date**, **End date**, and **Lane**. Separate tags with commas or semicolons. Quoted cells can contain separators and line breaks.

Choose **Import cards** to create one card per populated row. Dated rows use an existing date timeline or create one at the import point. The timeline expands to include the imported dates. Overlapping events stack within their named lanes. Dates accept `YYYY-MM-DD`, `M/D/YYYY`, or a four-digit year for January 1. Undated cards appear in a grid. One undo removes the import and restores the previous timeline.

## Agent editing

Open **Settings > Agent editing** to copy the active board and action schema into a chat. Paste the returned JSON and choose **Apply batch**. The browser also exposes `window.infiniteWhiteboard.inspectBoard()`, `.schema()`, and `.applyBatch(batch)` on the canvas page. Browsers with WebMCP can discover `inspect_board` and `edit_board` directly.

The following batch creates three tiers, connects them, and tags the selected cards. Coordinates use board pixels. A `ref` names a new card for later actions in the same batch. Use IDs from inspection for existing items. Include the inspected board's ID in `boardId` to target that board.

```json
{
  "label": "Build navigation skill tree",
  "actions": [
    { "op": "create_card", "ref": "map", "title": "Read a map", "x": 0, "y": 0 },
    { "op": "create_card", "ref": "bearing", "title": "Take a bearing", "x": 0, "y": 230 },
    { "op": "create_card", "ref": "route", "title": "Plot a route", "x": 0, "y": 460 },
    { "op": "connect_cards", "from": "map", "to": "bearing", "fromAnchor": "s", "toAnchor": "n" },
    { "op": "connect_cards", "from": "bearing", "to": "route", "fromAnchor": "s", "toAnchor": "n" },
    { "op": "set_selection", "ids": ["map", "bearing", "route"] },
    { "op": "update_selection", "changes": { "tags": ["navigation"] } }
  ]
}
```

`applyBatch` returns the new card and connection IDs. A successful batch creates one undo entry. An invalid operation reports its location and leaves the board and selection intact.

## Checks

Run the regression checks with:

```bash
node --test tests/*.test.mjs
```

For browser checks, install Python Playwright and Chromium. Set `WHITEBOARD_CHROMIUM` to use an existing Chromium executable.

```bash
python tests/browser/new_board.py
python tests/browser/board_menu.py
python tests/browser/layer_inspector.py
python tests/browser/canvas_gestures.py
python tests/browser/board_appearance.py
python tests/browser/templates_and_waypoints.py
python tests/browser/drawing_import_agents.py
python tests/browser/drawing_and_type.py
python tests/browser/timelines_and_trees.py
python tests/browser/canvas_ruler.py
python tests/browser/large_board_benchmark.py
```

### Large-board benchmark

The benchmark seeds 1,000 distinct 192 × 128 PNGs in IndexedDB and lays out 1,000 image cards in 40 columns. It uses a 1440 × 900 viewport, default snapping, and 12 undo snapshots. The table gives the median of five runs in headless Chromium 158.0.8127.0 on the same Linux host.

| Measurement | Before (84a179d) | After |
| --- | ---: | ---: |
| Open board and paint visible images | 1,291.5 ms | 195.5 ms |
| Drag one card through 12 pointer moves and release | 504.2 ms | 257.1 ms |
| Four zoom-in and four zoom-out steps | 1,065.8 ms | 264.0 ms |
| Mounted card elements after returning to 100% zoom | 1,000 | 35 |

Each input step waits for an animation frame. Open time starts at page navigation with a seeded local board. The benchmark includes image loading and rendering. Pass `--dist /path/to/another/checkout/dist` to run the same workload against a different build.

## Data and privacy

The application has no backend, analytics, remote fonts, CDN dependencies, or external API calls. Clearing site data for `127.0.0.1:8080` also clears locally stored boards and assets. Export a ZIP before clearing browser data or moving to another machine.

## Architecture

The UI and domain behavior are separated into small modules for canvas navigation, nodes, paths, groups, axes, persistence, imports, screenshots, exports, Markdown rendering, and shared dialogs/toasts. Every JavaScript file is kept below 500 lines.
