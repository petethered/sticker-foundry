# Sticker Foundry app icon

`make-icon-svg.mjs` draws `icon.svg` (a die-cut sticker with the app's magenta cut line, a peeling
corner and a forge flame, on a dark slate tile). To regenerate every size:

```sh
node build/icon-src/make-icon-svg.mjs
/Applications/Inkscape.app/Contents/MacOS/inkscape build/icon-src/icon.svg --export-type=png --export-filename=build/icon.png -w 1024 -h 1024
mkdir -p /tmp/icon.iconset && for s in 16 32 128 256 512; do sips -z $s $s build/icon.png --out /tmp/icon.iconset/icon_${s}x${s}.png; sips -z $((s*2)) $((s*2)) build/icon.png --out /tmp/icon.iconset/icon_${s}x${s}@2x.png; done
iconutil -c icns /tmp/icon.iconset -o build/icon.icns
magick build/icon.png -define icon:auto-resize=256,128,64,48,32,16 build/icon.ico
cp build/icon.png resources/icon.png
```
