# iColor 250 / LX610 job format

This describes how Sticker Foundry talks to a UniNet iColor 250, which is a rebadged Primera LX610. It's written from what goes over the wire: the jobs the vendor software submits to CUPS, and test jobs measured on a real printer. No vendor code or files are included in this project.

All of it is implemented in `src/core/printer/` and `src/main/cups.ts`. When this document and the code disagree, the code is right.

## Transport

Everything goes through the macOS print system (CUPS). Nothing talks to USB directly.

- **Finding the printer:** `/usr/bin/lpstat -v` lists queues and their device URIs. Queues whose URI matches `usb://UniNet/iColor250` or `usb://Primera/LX610` are the printer. `lpstat -p` says whether each one is enabled.
- **Print:** a PDF submitted through the queue's installed driver (below).
- **Cut:** a raw job (`lp -o raw`), which skips every CUPS filter and reaches the printer byte for byte.
- A print-and-cut label is two jobs on the same queue: the print, then the cut. Both describe the same page size, and the printer lines them up by top-of-form sensing.

Use absolute paths (`/usr/bin/lp`, `/usr/bin/lpstat`). A shell alias or PATH entry can shadow `lp`, and an Electron app's PATH is minimal anyway.

## Page geometry

| Property | Value |
|---|---|
| Printable width | 4.25 in (107.95 mm), 306 pt. Wider pages are refused as "Print out of bounds". |
| Label (page) length | 0.5–12 in (12.7–304.8 mm) |
| Length rounding | Up to 1/100 in, so the print and the cut job declare the same length |
| Minimum cut distance from any page edge | 0.05 in (1.27 mm) |
| Roll used per label | page length + about 9.5 mm (feed before the output cutter) |
| Cut origin | X across the roll from the left of the printable area; Y along the feed from the label's leading edge |

## Cut job

A cut job is a 16-byte header followed by HP-GL text.

### Header

```
offset  0   1   2   3   4     5      6      7      8      9..14   15
        1B  2A  12  0C  kind  len_hi len_lo wid_hi wid_lo  00 × 6  checksum
```

- `kind`: `0x40` for a cut job, `0x01` for a print job.
- `len` and `wid`: page length and width, big-endian, in 1/100 in. For example, `00 C8 01 A9` is 2.00 × 4.25 in.
- `checksum`: the sum of bytes 0–14, mod 256.

### Body

ASCII HP-GL, semicolon-terminated:

```
IN;SP1;US20;VS20;!FS10;
US20;VS20;!FS10;PU x0,y0;PD x1,y1;PD x2,y2;…;PD x0,y0;PD xo,yo;
SP1;US20;VS20;!FS10;PU …;PD …;            ← each further path
PU0,0;EX;
```

| Command | Meaning |
|---|---|
| `IN` | initialize |
| `SP1` | select the knife |
| `US n` | up (travel) speed |
| `VS n` | cutting speed |
| `!FS n` | knife force |
| `PU x,y` | move to x,y with the knife up |
| `PD x,y` | cut to x,y |
| `EX` | end of job |

- **Units:** 1/1000 in. This was measured on the printer: a predicted 94.0 × 86.4 mm spread cut at 94.7 × 86.0 mm, within ruler accuracy.
- **Knife settings:** the vendor software sent `US20;VS20;!FS10` in every job observed. Sticker Foundry accepts whole numbers from 1 to 60 and refuses anything else, and the Material panel warns when a material's knife settings differ from the observed ones: other values are untested.
- **Closing a path:** each path ends back at its start point, then continues 20 units (0.02 in) along its first segment. The overcut makes sure the shape is cut free.

### Calibration

Along the feed, the knife doesn't land exactly where it's told. The error grows with distance from the label's **end**, not from its start. Sticker Foundry corrects each commanded point per material:

```
physical_x = offsetX + scaleX × cmd_x
physical_y = offsetY + scaleY × cmd_y − (scaleY − 1) × (L − anchorY)
```

- `L` is the label length in mm; `anchorY` is the point before the end where the stretch has no effect.
- The built-in default, fitted on gloss paper from ring tests at 2, 4 and 8 in: `scaleY` 1.018 pivoting 18.8 mm before the end, `offsetX` −0.32 mm, `scaleX` 1.0036.
- The in-app **Cut alignment** tool prints 2, 4 and 6 in test labels with mm scales, asks what's visible after peeling, and fits per-material values.
- Accepted ranges: stretch 0.95–1.05, offsets within ±5 mm.

## Print job (current path)

For now, Sticker Foundry renders each label to a PDF, 306 pt wide and the label's length, and prints it through the vendor's installed CUPS driver:

```
lp -d <queue> -t <title>
   -o media=Custom.306.00x<length_pt>
   -o ColorMatching=<value>
   -o PrintQuality=Quality<1-4>
   -o Saturation=<60-100>
   label.pdf
```

`ColorMatching` must be one of the driver's values: `LinearTable`, `BestForGraphics`, `BestForPhotos`, or one of the eleven per-stock ICC settings (`ICCDyeGlossPaper` … `ICCPigmentGlossPremium`; the full list is in `src/core/printer/device.ts`). `lp` splits `-o` values on spaces, so values that aren't on the list are refused before `lp` runs.

**Why this matters:** the vendor's driver filters are Intel-only and run under Rosetta 2, which Apple is removing. Cutting already works without any vendor code. Printing without the vendor driver needs a native encoder for the print stream, and that is still in progress.

## Known, not yet used by the released app

- **Output cutter control:** the printer's cut-off mode can be set with raw command records, which allows 2 or 3 cut-off passes per label for stock that doesn't separate cleanly.
- **Status:** the printer reports status (label presented, cutter state, errors) as fixed-size records on the USB back-channel.

Both are being worked on and will be documented here when they ship.
