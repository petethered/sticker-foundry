<p align="center">
  <img src="build/icon.png" width="128" alt="Sticker Foundry icon">
</p>

<h1 align="center">Sticker Foundry</h1>

<p align="center">
  Die-cut sticker printing and cutting for the <b>UniNet iColor 250</b> and <b>Primera LX610</b>, on Apple silicon Macs.
</p>

---

Drop in images, get clean die-cut stickers laid out on the roll, then print and kiss-cut them in one go. Sticker Foundry aims to replace the two Intel-only vendor programs this printer depends on on a Mac, the print driver and the separate cutting app. It already replaces the cutting app.

## Why

The iColor 250 is a roll-fed inkjet label printer with a built-in knife. On macOS, printing needs the vendor's CUPS driver, and cutting only works from a separate cutting app. Both are Intel-only and run through Rosetta 2, which Apple is removing: macOS 27 is the last release with general Rosetta support. After that, these printers can neither print nor cut from a Mac.

Sticker Foundry generates its own cut jobs and sends them through the Mac's print system, with no vendor code. **Cutting already works without any vendor software.** Printing still goes through the vendor driver for now; a native print path is in progress (see [Status](#status)).

## Features

**Bring images in**
- Drag in PNG, JPEG, WebP or HEIC photos, paste from the clipboard, or drag images straight out of a web browser.
- Transparent PNGs work best. Flat white backgrounds are removed automatically, without losing white art inside the design.
- Sticker *mockups* are cleaned up: the old white border, drop shadow and background are peeled off.
- Speck removal, edge halo cleanup, hole filling, and an option to leave out tiny stray pieces.
- A warning when a sticker's print resolution drops below about 300 dpi.

**Cut lines, generated rather than drawn**
- Traced automatically around the art, with an adjustable rim (offset) and rim fill: white, a colour, or extended edge pixels.
- Bleed past the cut line, so small misalignment never shows a white sliver.
- Smoothing, rounded or sharp corners, and shape presets (circle, rounded rectangle, square).

**Layout**
- **Free mode** packs stickers onto as few labels as possible. Stickers nest by their actual cut shape, rotate when that helps, and can be dragged by hand.
- **Sticker sheet mode:** pick a sheet length (0.5–12 in), drop a stack of images, and get one of each sized as large as will fit.
- Quantities, Full Width, a sheet background image printed behind the stickers, and a live preview with the cut lines and waste %.

**Print and cut**
- Print and cut, print only, or cut only, with copies.
- Materials for each of the driver's 11 stock profiles (dye and pigment), with knife settings and cut calibration per material.
- A **Cut alignment** tool: print three test labels, read the mm scales after peeling, and it fits the correction for you.
- Projects save as `.icstudio` files with the original images inside, plus undo/redo and recent projects.
- **Works without a printer:** make and save stickers on any Mac, and print from the one the printer is connected to.

**Menus and shortcuts**
- A full Mac menu bar. File has New ⌘N, Open… ⌘O, Open Recent, Add Images… ⌘I, Save ⌘S, Save As… ⇧⌘S and Print… ⌘P. ⌘F pops the File menu up over the window.
- Undo ⌘Z and redo ⇧⌘Z, Duplicate sticker ⌘D, and Free layout / Sticker sheets with ⌘1 / ⌘2.
- In the sticker list, ↑ ↓ pick a sticker, + − change its quantity, Esc deselects, and ⌫ removes it after asking.
- ⌘P only takes you to the Print button. A keystroke never starts the printer on its own.

## Requirements

- An **Apple silicon Mac** (M1 or newer) running macOS 13 or later.
- For printing and cutting: a **UniNet iColor 250** or **Primera LX610** connected over USB, with its print queue added in System Settings → Printers.
  - **Printing** currently needs the vendor's macOS driver installed.
  - **Cutting** needs only the queue. Its device must show as `usb://UniNet/iColor250` or `usb://Primera/LX610`. Adding the queue without the vendor driver hasn't been tested yet; reports are welcome.

## Install

1. Download the latest `Sticker-Foundry-…-arm64-adhoc.dmg` from [Releases](https://github.com/petethered/sticker-foundry/releases), open it, and drag **Sticker Foundry** to Applications.
2. Open it. macOS says it can't verify the developer, because the build isn't notarized yet. Click **Done**.
3. Open **System Settings → Privacy & Security**, scroll down, click **Open Anyway** next to Sticker Foundry, and enter your password.

From then on it opens normally. You need to do this once per new version.

Or build it yourself; see [docs/BUILDING.md](docs/BUILDING.md).

## First print

1. Load your stock and check that the printer shows up in the bar at the bottom of the window.
2. Choose your stock under **Material**.
3. Drop in an image. Adjust the size and rim on the right, and check the preview.
4. Choose **Print and cut** and press the button.

Only **Gloss paper (dye)** ships with a measured cut calibration. For any other stock, run **Material → Cut alignment…** once first. It saves the correction to a copy of the material.

## Status

| | |
|---|---|
| Cutting (raw jobs, no vendor code) | ✅ Works |
| Printing | ✅ Works, through the vendor driver (needs Rosetta) |
| Multi-pass output cut-off | 🚧 In progress |
| Native printing (no vendor driver) | 🚧 In progress: the print stream format is being documented |
| Printer status and ink levels | 🚧 In progress |
| Windows | Planned |

## How it works

- **Images:** each image goes through a pipeline in a Web Worker at 600 dpi. It removes the background, builds an alpha mask, traces the cut line, then adds the rim and bleed.
- **Layout:** labels are packed on an occupancy grid of each sticker's printed shape.
- **Printing:** each label is rendered as a PDF and printed through the driver. The cut follows as a raw CUPS job: a 16-byte header plus HP-GL, calibrated per material.

The details are in [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md), and the printer job format is in [docs/PROTOCOL.md](docs/PROTOCOL.md).

Built with Electron, React, TypeScript, zustand, pdf-lib and d3-contour. Tested with Vitest and Playwright.

## Contributing

Bug reports, printer and stock reports, and pull requests are welcome. See [CONTRIBUTING.md](CONTRIBUTING.md), and read its printer-safety section before sending anything to real hardware.

## License

Copyright © 2026 Meezer, LLC.

Sticker Foundry is free software: you can redistribute it and/or modify it under the terms of the [GNU General Public License](LICENSE), version 3 or (at your option) any later version. It is distributed in the hope that it will be useful, but **without any warranty**; see the license for details.

The license covers the code. The **Sticker Foundry** name and icon belong to Meezer, LLC.

## Disclaimer

- Sticker Foundry is an independent project. It is **not affiliated with, endorsed by, or supported by** UniNet, Primera Technology or Craft Edge.
- UniNet, iColor, Primera and LX610 are trademarks of their respective owners, and are used here only to say which hardware this works with.
- This project contains no vendor code, drivers, profiles or other vendor files.
- The printer job format was worked out, for interoperability, from the jobs the printer's own software submits.
- Use it at your own risk: wrong settings can waste stock or, in principle, stress the hardware.
