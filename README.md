# Learning Curve website

The landing page at <https://carthadash.github.io/learning-curve/>. It is plain HTML, CSS and
JavaScript with no build step: what is in this folder is what the browser gets. GitHub Pages
serves it from the `gh-pages` branch, which holds this folder and nothing else.

## See it on your computer

```sh
python3 -m http.server 4173 --directory site
```

Then open <http://localhost:4173>. Reload the page after each change.

## Publish a change

Commit the change on `main` and push it, then copy this folder to `gh-pages`:

```sh
git push origin main
git subtree push --prefix site origin gh-pages
```

The site updates a minute or two later.

## What is where

| File | What it holds |
|---|---|
| `index.html` | Every section of the page, in order, each marked by a numbered comment |
| `styles.css` | The styles, in blocks numbered the same way (`/* ---------- 4. personas ---------- */`) |
| `js/main.js` | Smooth scrolling and the scroll-driven scenes, one numbered block per scene |
| `js/graph.js` | The graph of ideas (section 5), drawn on a canvas |
| `js/personas.js` | The marble hall (section 4): the six busts, hover, zoom and the info card |
| `assets/` | The app icon and the six busts (`assets/busts/*.glb`) |
| `tools/busts/` | How the busts are made from the museum scans; not part of the page |

The sections, top to bottom: 1 hero, 2 a chat wall becomes steps, 3 the app window, 4 the marble
hall, 5 the graph of ideas, 6 more tools, 7 yours on your Mac, 8 download.

## Adding to it

- **A scroll scene** (a section that plays as you scroll): copy a `<section class="scene ...">`
  block in `index.html` and give it a new `data-scene` name and a `--len` (how long it scrolls).
  Add its styles under a new numbered block in `styles.css`, and in `js/main.js` a numbered block
  that sets `scenes.<name> = (p) => { ... }`, drawing the scene from its progress `p` (0 at its
  start, 1 at its end). The frame loop finds it by its `data-scene` name.
- **A plain section** (no scroll animation), like the download section: add it to `index.html`
  and style it in `styles.css`. Nothing else is needed.
- **A persona**: add an entry to `PERSONAS` at the top of `js/personas.js` and a bust to
  `assets/busts/` (see `tools/busts/README.md`). The hall is laid out for six figures; a seventh
  also needs the spacing in `layout()` in the same file.
- **Words only**: change them in `index.html` (or in `PERSONAS` for the hall's cards).

Check every change on a phone-sized window as well (the browser's device toolbar), since the
layout changes below 820 px wide.

## Rules for this site

- Nothing personal: no names, schools, marks or real lessons. Pictures use made-up content.
- Anything added that someone else made (code, fonts, models, sounds) must be free to use under a
  licence that fits GPL-3.0, and gets a credit in the footer.
- Motion is part of the design. The hall's zoom is skipped when the system asks to reduce motion;
  do the same for any new camera move.
