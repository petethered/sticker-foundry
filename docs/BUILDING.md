# Building and packaging

Sticker Foundry is packaged with electron-builder (`electron-builder.yml`). The output is an arm64 (Apple silicon) dmg.

## From source

```sh
npm ci                # clean install (Node 22.12+)
npm test              # unit tests
npm run build         # type check + bundle → out/
npx playwright test   # app smoke tests (needs the build)
npm run dev           # run with hot reload
```

## Ad-hoc signed dmg (no Apple Developer account needed)

```sh
npm run dist:adhoc    # → dist/Sticker-Foundry-<version>-arm64-adhoc.dmg
```

- The app is **ad-hoc signed**: sealed, so a downloaded copy isn't reported as "damaged". There's no hardened runtime and no notarization.
- **First launch on another Mac:**
  1. Drag the app to Applications and open it. macOS says it can't verify the developer; click **Done**.
  2. Open System Settings → Privacy & Security, scroll down, click **Open Anyway** next to "Sticker Foundry", and enter the Mac's password.
  3. After that it opens normally. Each new build needs this once.

This is the build attached to GitHub releases until a notarized one exists.

## Signed and notarized dmg

```sh
npm run dist          # sign + notarize + dmg → dist/
```

This needs a **Developer ID Application** certificate in the login keychain. Check with:

```sh
security find-identity -v -p codesigning | grep "Developer ID Application"
```

If more than one is installed, pin the one to use in `electron-builder.yml` under `mac:` with `identity: "Name (TEAMID)"`.

Notarization reads these from the environment. Never commit them.

| Variable | Value |
|---|---|
| `APPLE_ID` | the Apple ID email on the developer team |
| `APPLE_APP_SPECIFIC_PASSWORD` | from appleid.apple.com → Sign-In and Security → App-Specific Passwords |
| `APPLE_TEAM_ID` | the 10-character team id (developer.apple.com → Membership) |

Notarization uploads to Apple and usually takes 2–10 minutes. To verify the result:

```sh
spctl -a -vv "dist/mac-arm64/Sticker Foundry.app"      # expect: accepted, source=Notarized Developer ID
xcrun stapler validate "dist/mac-arm64/Sticker Foundry.app"
```

## Notes

- The entitlements (`build/entitlements.mac.plist`) are only the JIT pair Electron's V8 needs under the hardened runtime.
- File associations: `.icstudio` projects, plus png/jpg/webp/heic images as an alternate opener.
- The icons are `build/icon.icns`, `build/icon.ico` and `build/icon.png`. The source is in `build/icon-src/`; see the README there to regenerate them.
- User data lives in `~/Library/Application Support/Sticker Foundry/` (`recent.json`, `materials.json`).
