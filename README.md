# Trace

A drawing and animation practice page. Choose a picture in the repository, fade it back, and draw over it with smooth vector lines or 20 × 20 pixel cells.

## Draw and animate

- **Line / Pixel** switches between smooth strokes and block-by-block marks.
- **＋ Frame** starts a blank frame; **Duplicate** copies the current one so you can change a few marks.
- **Onion** shows the previous frame faintly. **Play** previews the sequence; adjust FPS from 1 to 12.
- **Download frame** saves the current drawing as a standalone SVG with its reference image embedded.
- **Download sprite sheet** saves the sequence as one SVG, with frames arranged side by side.
- **Save project / Open project** preserve and restore the editable frame sequence and drawing settings in a `.trace.json` file.

## Updating

The inline HTML bootstrap checks the latest GitHub commit with a six-second deadline, remembers the last known SHA, and loads `trace.js` from the same commit as the page. The branch entrypoint uses raw.githack's mutable URL; the version badge and commit-pinned builds use hash-addressed rawcdn.githack URLs.

A stale cached HTML entrypoint can still delay the bootstrap itself. A guarantee that every refresh receives the newest HTML requires an entrypoint host that serves HTML with `Cache-Control: no-cache`; JavaScript inside the page cannot change the host's response headers.

Open [index.html](index.html) in a browser with internet access. The app loads [trace.js](trace.js) and lists SVG and image files stored in the repository root. Add more references there and reload the page.
