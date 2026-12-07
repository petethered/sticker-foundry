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

Builds are signed as **Developer ID Application: MEEZER LLC (9D9QLD669R)**, pinned in `electron-builder.yml` under `mac:` with `identity`, because a personal Developer ID is installed on the build Mac too. On a new Mac, import the certificate and its key from the `.p12` backup (double-click it, keychain **login**).

Versions up to 1.3.1 were signed with a personal Developer ID (team VQMRAC73L9). An installed app only accepts updates signed by the same team, so 1.3.x won't update itself to an LLC-signed build: those users download the dmg and reinstall once. Say so in that release's notes.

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

## Releasing (with in-app updates)

The app updates itself from GitHub releases with electron-updater (`src/main/updater.ts`): it checks at launch, every 4 hours, and on wake or unlock when the last check is an hour old. An update downloads in the background and installs when the user clicks **Restart to update** or next quits, never during a print. Only notarized builds update, and each must be signed with the same Developer ID.

1. Bump the version (`npm version x.y.z --no-git-tag-version`) and commit.
2. Build with the stored notarization credentials:
   ```sh
   APPLE_KEYCHAIN_PROFILE=sticker-foundry-meezer npm run dist
   ```
   This makes the dmg (for people installing), plus the zip, its blockmap and `latest-mac.yml` (for the updater).
3. Publish all four to the release:
   ```sh
   gh release create vx.y.z dist/Sticker-Foundry-x.y.z-arm64.dmg \
     dist/Sticker-Foundry-x.y.z-arm64-mac.zip dist/Sticker-Foundry-x.y.z-arm64-mac.zip.blockmap \
     dist/latest-mac.yml --title "Sticker Foundry x.y.z" --notes-file notes.md
   ```
   Without `latest-mac.yml` on the latest release, installed apps don't see the update.

The keychain profile is made once with `xcrun notarytool store-credentials sticker-foundry-meezer --apple-id <LLC Apple ID> --team-id 9D9QLD669R`; it replaces the three environment variables above.

## Notes

- The entitlements (`build/entitlements.mac.plist`) are only the JIT pair Electron's V8 needs under the hardened runtime.
- File associations: `.icstudio` projects, plus png/jpg/webp/heic images as an alternate opener.
- The icons are `build/icon.icns`, `build/icon.ico` and `build/icon.png`. The source is in `build/icon-src/`; see the README there to regenerate them.
- User data lives in `~/Library/Application Support/Sticker Foundry/` (`recent.json`, `materials.json`).
