# Gallery Wall

A WebGL tile wall of the National Gallery of Art's 63,862 open-access (CC0) artworks, for finding book cover art.
Live at https://lab.wboechler.com/nga-gallery-wall/

- `index.html`, `artwork.html?id=…`, `boards.html` share one shell. barba.js swaps the `data-barba="container"` between them.
- `js/gl.js` runs one three.js canvas under the page. Artwork images are planes that track their DOM placeholders, with shader motion: scroll bend, a gentle hover zoom, flight between pages. A post pass draws the fog (day and night palettes), pointer glow, grain and page curtain.
- Type is Adobe Jenson Pro (fonts/, from Will's own files). Images stream from NGA's IIIF server (`api.nga.gov/iiif`). If the browser can't read them into WebGL (CORS), the page falls back to plain `<img>` tiles.
- Light and dark themes: the head script picks one before first paint (saved choice in `gw-theme`, else the system setting). CSS tokens switch on `html[data-theme]`; the shaders tween a `uDark` uniform.
- `cover.html` is Cover Studio, a port of Scriptorium's Cover Maker (`js/cover/engine.js` follows Scriptorium's `coverDesign.js` and `printCover.js`). "Make a cover" on an artwork page starts an ebook front (1600 × 2560 px) that can switch to a paperback wrap: back, spine and front with 0.125″ bleed, spine estimated from the page count (0.0025″ a page) or typed in from the printer. Layers are image, colour or text, placed in inches relative to their panel, so they stay put when the spine changes. Exports PNG, JPEG or a one-page PDF with TrimBox/BleedBox at 300 ppi. Export reads NGA's full-size image; if the browser can't (CORS), it asks for a downloaded copy. Covers are saved in localStorage (`gw-covers`); `cover.html` with no query lists them. The Covers pill in the header opens that list. Switching a wrap to ebook sets its back and spine layers aside (`design.parked`) and switching back restores them.
- Cover Studio edits: image layers have Looks (one-click presets), Tone (exposure, contrast, highlights, shadows, whites, blacks), Colour (warmth, tint, saturation), a three-point Curve, Sharpen and Vignette (`js/cover/adjust.js`). They run on the pixels at the size each picture is drawn, so the preview and the 300 ppi export match, and they're cached per layer. A picture whose pixels the browser can't read (no CORS) shows unedited. Text and image layers have shadows with strength up to 5 (over 1 stacks extra passes for a denser shadow), softness, offset and colour. Colour layers are solid or a gradient from any edge or round the edges, fading to clear or into a second colour.
- Search (`search()` in `js/data.js`) matches whole words in any plural form ("wolf" finds wolves, not Wolfe). A word that matches nothing whole falls back to word starts, so half-typed names still work. Mood words also try a few related words from `SYN` (moon → moonlight, moonlit; night → nocturne), weighted lower; the wall lists them under the count, and a word in "quotes" turns them off. With two or more words and under 30 works that have them all, works missing one word follow. "Sharp enough for" keeps images big enough for an ebook front, a 6 × 9 print front, or a full 6 × 9 wrap at 300 ppi. Everything on the wall is already CC0: `build.py` keeps only open-access images.
- Boards are kept in localStorage. Export/import on the Boards page moves them between browsers.
- After changing anything in js/ or css/, run `python3 tools/version.py`. It stamps content hashes into each page's import map so visitors don't get stale cached code after a deploy.
- Vendored: three.js 0.180.0, @barba/core 2.10.3, lenis 1.1.20. No build step.
- Add `?debug` to a URL to see barba's transition logs. `window.__gw` exposes the renderer state.

## Refreshing the data

```sh
git clone --depth 1 https://github.com/NationalGalleryOfArt/opendata /tmp/nga
python3 tools/build.py /tmp/nga/data data
```
