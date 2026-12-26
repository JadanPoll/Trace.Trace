# Trace

A drawing and animation practice page. Choose a picture in the repository, fade it back, and draw over it with smooth vector lines or 20 × 20 pixel cells.

## Draw and animate

- **Line / Pixel** switches between smooth strokes and block-by-block marks. Line size is shown only in Line mode.
- **＋ Frame** starts a blank frame; **Duplicate** copies the current one so you can change a few marks.
- Frame navigation, **Onion**, **Play**, FPS, and **Delete** appear once the project has multiple frames.
- **Save project** preserves the editable frame sequence and drawing settings in a `.trace.json` file. **File** contains Open project and the two SVG exports.
- **Export frame SVG** saves the current drawing with its reference image embedded. **Export sprite sheet** arranges the frames side by side.

## Updating

The inline HTML bootstrap checks the latest GitHub commit with a six-second deadline, remembers the last known SHA, and loads `trace.js` from the same commit as the page. The branch entrypoint uses raw.githack's mutable URL; the version badge and commit-pinned builds use hash-addressed githack URLs.

A stale cached HTML entrypoint can still delay the bootstrap itself. A guarantee that every refresh receives the newest HTML requires an entrypoint host that serves HTML with `Cache-Control: no-cache`; JavaScript inside the page cannot change the host's response headers.

Open [index.html](index.html) in a browser with internet access. The app loads [trace.js](trace.js) and lists SVG and image files stored in the repository root. Add more references there and reload the page.
