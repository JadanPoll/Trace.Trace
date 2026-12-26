# Trace

A calm, zero-dependency drawing and animation practice studio. Start sketching right away on blank paper, choose a study from the repository, or drop/paste any reference image.

## Draw & Learn

- **Line, Pixel, Eraser, and Fill**: Tap the active brush pill (or hold on the canvas) to switch tools, colors, size, and toggles.
- **QuickShape snap**: Pause at the end of a line stroke to snap straight lines (with 0°/45°/90° angle lock), circles, ellipses, or rectangles.
- **Pen pressure**: Stylus/pen devices automatically draw tapered calligraphic strokes when **Pen pressure** is enabled.
- **Helpers menu**:
  - **Flip canvas (`M`)** mirrors the view horizontally so you can spot proportion mistakes immediately.
  - **Symmetry draw** mirrors every stroke across the center line.
  - **Grid** toggles Rule of thirds or Light sketch guides.
  - **Peek reference** hides your drawing so you can compare against the original.
- **Undo / Redo & Autosave**: Full history stack (`Ctrl/Cmd+Z`, `Ctrl/Cmd+Shift+Z`) plus automatic browser session saving. Switching pictures keeps your drawing instead of clearing it.
- **Bring your own images**: Drag and drop, paste (`Ctrl/Cmd+V`), or use **File → Add local image…**.
- **Zoom & Pan**: Mouse wheel zooms toward the cursor; middle-drag or `Space`+drag pans; two-finger pinch works on touch.

## Animate

- **Timeline filmstrip**: Click any miniature thumbnail to jump to a frame. Add (`＋ Frame`), duplicate (`Dup`), reorder (`‹` / `›`), delete, and set per-frame hold (`1×`, `2×`, `3×`).
- **Onion skinning**: Cycles **Off** → **Prev** (coral tint) → **Prev+Next** (coral previous + teal next).
- **Playback**: **Loop** or **Ping-pong** with live FPS (1–16).
- **Exports (`File`)**: Frame PNG (2000×1400), Frame SVG, transparent Sprite Sheet PNG, Sprite Sheet SVG, Animation WebM, and editable `.trace.json` projects (compatible with v1 projects).

## Keyboard Shortcuts

- `B` Line · `P` Pixel · `E` Eraser · `F` Fill
- `G` Guide toggle · `M` Flip canvas
- `[` / `]` Brush size · `Ctrl/Cmd+Z` Undo · `Ctrl/Cmd+Shift+Z` / `Ctrl/Cmd+Y` Redo
- `Space` Play/Pause (when 2+ frames) · `←` / `→` Frame step · `Escape` Close popovers

## Updating

When hosted on `githack.com`, the HTML bootstrap checks the latest GitHub commit and loads the commit-pinned `trace.js`. When opened locally, it loads `./trace.js` directly so local edits take effect immediately.
