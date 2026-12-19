# Architecture

Sticker Foundry is an Electron app: React and zustand in the renderer, Node in the main process, and a pure TypeScript core shared by both and by the command-line tools.

```
src/
  core/       pure TypeScript: images, geometry, layout, project format, printer bytes
  main/       Electron main process: CUPS, job sending, files, HEIC, web images
  preload/    exposes window.icolor to the renderer
  renderer/   React UI, zustand store, sticker worker pool
  shared/     types and IPC channel names used on both sides
  cli/        hardware tools run with tsx (icolor-cut, send-sample, icolor-regtest)
```

## The core boundary

`src/core/` imports nothing from `electron`, `fs`, `child_process` or `usb`. That keeps it usable from the renderer, a Web Worker, the main process and the CLIs alike, and it's where most of the unit tests are (`test/core/`). Anything that touches the OS goes in `src/main/`.

## Renderer ↔ main

- The preload script exposes one object, `window.icolor`.
- Its contract is the `IcolorApi` interface and the `IPC` channel names in `src/shared/api.ts`.
- A new call touches four places: `shared/api.ts`, `preload/index.ts`, `main/ipc.ts` and the handler itself.
- Messages from main to the renderer are `on…` subscriptions: files opened from Finder, close requests and menu commands. Each returns a function that stops listening, and effects call it on cleanup (React's StrictMode mounts twice in development).
- The menu bar is built in `main/menu.ts` and rebuilt when the recent-projects list changes. Each item sends a `MenuCommand`, and `renderer/src/shortcuts.ts` carries it out through the same store actions the buttons use. Commands are ignored while a dialog is open. That file also handles the sticker-list keys that have no menu item.

## From an image to stickers

`core/sticker.ts` `buildStickers(rgba, settings)` turns one decoded image into one or more `BuiltSticker` pieces:

1. **Background:** removes a flat background when the image has no transparency, and peels an existing white die-cut border off sticker mockups (shadow, background, old border). The art is then turned by `rotationDeg`, keeping its scale.
2. **Mask:** alpha threshold, speck removal, optional hole filling, leaving out tiny pieces, and joining or separating disconnected parts.
3. **Cut line:** traced around the mask (`geometry/contour.ts`), simplified and smoothed, or replaced by a shape preset (circle, rounded rectangle, square).
4. **Finish:** rim offset and fill (white, a colour, or extended edge pixels), plus bleed past the cut so small misregistration shows no white sliver. The work resolution is 600 dpi.

When a built sticker is too big for one label in either orientation, the store shrinks its art height to the largest that fits (`oversizeFitHeight` in `core/layout/pack.ts`) and says so in the notice banner. It checks when a build finishes and whenever the project changes (a narrower material or shorter sheet rebuilds nothing). The shrink replaces the current undo step rather than adding one, so it joins the edit that caused it.

This runs off the UI thread: `renderer/src/sticker.worker.ts`, through a small pool in `stickerPool.ts`. The store keeps a `Build` per sticker (`building`, `ok` or `error`) and rebuilds when its settings change.

## Contact sheets

`core/image/contactSheet.ts` `splitContactSheet(rgba)` cuts one image holding many stickers into one image per sticker, which are then added like any other image (named `<sheet> 1.png`, `<sheet> 2.png` and so on):

1. **Cells:** a recursive XY-cut on rows and columns of one flat color. Grid lines and dark gutters are cut out at any width, background gaps only when wide enough. A flat row across a flat-colored shape is told apart from a grid line by what lies on both sides of it.
2. **Stickers:** in each cell, the art (out of reach of a background flood fill and clearly not background colored), without line and card-corner leftovers at the cell's edge, holes filled, grouped across small gaps. Pieces much smaller than the largest sticker are attached to a nearby sticker or left out.
3. **Crops:** each sticker is cropped at full resolution, and everything but its art and the art's anti-aliased edge is painted flat background, so old borders, shadows and neighbours don't reach the sticker pipeline.

It runs in the sticker worker (`split` request), which also encodes the crops as PNG.

## Layout

- **Free mode** (`core/layout/pack.ts`) packs pieces onto as few labels as possible, rotating 0° or 90°. Each piece's footprint is an occupancy grid of its printed shape (`footprint.ts`), so stickers nest by cut shape rather than by bounding box. Pieces can be pinned by hand.
- **Sheet mode** (`core/layout/sheet.ts`) takes a stack of images and a fixed sheet length. Its style is one of:
  - **Auto layout** searches for the largest common size at which one of each fits. By default each sticker's art covers the same visual area.
  - **2 across / 3 across** (`gridCells`) splits the usable width into equal columns 2 mm apart (or the page gap, if wider), with as many rows as keep the cells closest to square (2 across: 4 per 4 in sheet; 3 across: 9). Each sticker is sized to fill its own cell, turned 90° when that makes it larger (unless its turn is locked), and centered. Once built, each is re-centered in its planned cell at its real size (`placeBuiltInGrid`) rather than re-packed; one that came out bigger than its cell is reported as unplaceable.
- **Turn lock:** Turn left/right and the Rotation slider set `turnLocked` on the sticker. Every layout then leaves it as turned (`PackItem.fixedTurn`), so the packer never adds its own 90° turn on top. Projects saved before the lock open with it set on any sticker that was already turned.
- Layout is derived state. The store recomputes it from the project and the current builds and never saves it.

## Projects

- A `.icstudio` file is a zip holding `project.json` and the original images under `images/` (`core/project/archive.ts`). Masks and cut lines are rebuilt on load.
- `core/project/schema.ts` validates with zod, and versions with `PROJECT_VERSION` and `migrate()`. Schema changes go through `migrate()` so older files still open.
- Undo is a snapshot history (`core/history.ts`). The store merges edits to the same control within 800 ms into one step.
- Snapshots are immutable, so "unsaved" is a reference comparison: `project !== savedProject`.
- Materials (driver colour setting, quality, saturation, knife settings, cut calibration) are built-in presets plus the user's own. The user's are stored app-wide in `materials.json`, not in projects.

## Printing and cutting

`main/jobs.ts` `sendLabels`:

1. **Prepares every label first.** It renders the PDF (`core/render/labelPdf.ts`) and builds the cut job (`core/printer/cutjob.ts`), which checks knife settings, calibration and edge distance. One bad label means nothing is sent.
2. **Sends each label for each copy:** the print through the vendor driver, then the cut as a raw job.
3. **A failed print stops the run,** so a cut never lands on a label that wasn't printed.

The byte format, page limits and calibration model are in [PROTOCOL.md](PROTOCOL.md).

## Running without a printer

No queue, or CUPS unreachable, is a normal state. The print bar says so, and building, laying out and saving all keep working. The e2e suite covers this by launching the app with `CUPS_SERVER` pointed at a missing socket. `e2e/helpers.ts` `launch(env)` accepts extra environment variables for cases like this.

## Tests

- `test/`: Vitest unit tests, mostly against `core/`. Hardware calls go through an injectable `Runner`, so CUPS is faked.
- `e2e/`: Playwright drives the built app (`out/main/index.js`) with a fresh user-data folder per test. It runs serially.
- `test/samples/`: AI-generated sticker mockups and a rotated HEIC, used to test cleanup on realistic input.
