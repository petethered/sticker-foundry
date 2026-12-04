# Contributing

Thanks for helping. Sticker Foundry is a small project, so issues and pull requests are both welcome. If you own an iColor 250 or Primera LX610, reports of what works on your printer and stock are especially useful.

## Setup

```sh
npm ci
npm run dev                                   # run the app with hot reload
npm test                                      # unit tests
npx vitest run test/core/pack.test.ts         # one file
npx vitest run -t "findQueues"                # tests matching a name
npm run typecheck && npm run lint
npm run e2e                                   # build, then Playwright app tests
```

See [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) for how the code fits together, [docs/PROTOCOL.md](docs/PROTOCOL.md) for the printer side, and [docs/BUILDING.md](docs/BUILDING.md) for packaging.

## Pull requests

- Keep each change focused, and add tests. Most logic lives in `src/core/` and is easy to unit test. UI flows belong in `e2e/smoke.spec.ts`.
- `npm test`, `npm run typecheck`, `npm run lint` and `npm run e2e` should pass. `npx eslint . --fix` applies the formatting (Prettier: no semicolons, single quotes, 100 columns).
- Keep `src/core/` free of `electron`, `fs`, `child_process` and `usb` imports.
- Project file changes go through `migrate()` in `src/core/project/schema.ts`, so older `.icstudio` files keep opening.
- User-facing text is plain language and says what to do next.

## Printer safety

You can damage a printer, or waste a lot of label stock, with bad bytes.

- **Never guess device commands.** Only send byte sequences that are documented in `docs/PROTOCOL.md` and observed from the printer's own software. If you've found something new, open an issue with your evidence first.
- **Nothing is sent without `--send`.** The hardware CLIs (`npm run icolor-cut`, `send-sample`, `icolor-regtest`) only write the job files (`.prn`, plus a PDF for `send-sample` and `icolor-regtest`) unless you add `--send`. Inspect those first, and send only with stock loaded and someone at the printer.
- `buildCutJob` is the last gate before the device. It refuses out-of-range knife settings, calibration values and cuts near the page edge. Don't loosen those checks without measurements to back the change.
- Don't commit captures from vendor software, or any vendor files (drivers, ICC profiles, colour tables).

## License

Sticker Foundry is licensed under the [GNU General Public License v3.0 or later](LICENSE). By contributing, you agree your contributions are licensed the same way.
