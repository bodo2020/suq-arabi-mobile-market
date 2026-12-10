# iPhone (iOS) build and TestFlight (سوبر ماركو)

No Mac is needed: `.github/workflows/ios-build.yml` builds on a GitHub-hosted Mac
(`macos-26`, Xcode 26). macOS minutes are free because this repository is public.

- Bundle ID: `com.elmadawy.market.customer` (same as Android; never change it).
- `ios/` is generated (`npx cap add ios`) and git-ignored, like `android/`. Every native
  iOS change goes in `scripts/prepare-ios.mjs` (Info.plist, version, icon, launch screen).
- iPhone only, portrait. Icon: `resources/ios/AppIcon-1024.png` (square, no transparency).
- Left out on iPhone (`capacitor.config.ts` → `ios.includePlugins`): ML Kit barcode
  (iPhone uses the in-page camera reader) and push notifications (need an APNs key and
  the iOS Firebase app first).
- Version: `ios-release.json` `versionName`. The build number is the workflow run number,
  so every upload gets a new one automatically.

## Every run (no Apple account needed)

Pull requests that touch the iOS files, pushes to `main`, and manual runs build the app for
the iPhone simulator, launch it, and save `1-launch.png`, `2-home.png` and the simulator
app zip as the run's artifact. This proves the iOS project compiles and opens.

The artifact also has `SuperMarko-<version>-<build>-unsigned.ipa`. An iPhone cannot install
it as is (sending it on WhatsApp does not work). It can be re-signed and installed from a
Windows PC with the iPhone on a cable using Sideloadly and an Apple ID; with a free Apple ID
the app stops opening after 7 days. For friends and customers use TestFlight below.

## TestFlight / App Store (needs the Apple Developer Program)

Once, by the account owner:

1. Join the Apple Developer Program (99 USD a year): https://developer.apple.com/programs/
2. App Store Connect → Apps → **+ New App**: platform iOS, name `سوبر ماركو`, primary
   language Arabic, bundle ID `com.elmadawy.market.customer` (register it under
   Certificates, Identifiers & Profiles → Identifiers if it is not in the list), any SKU.
3. App Store Connect → Users and Access → Integrations → App Store Connect API →
   **Team Keys** → generate a key with **Admin** access (needed for cloud signing).
   Download the `.p8` file (only downloadable once) and note the **Key ID** and **Issuer ID**.
4. Team ID: https://developer.apple.com/account → Membership details.
5. GitHub repository → Settings → Secrets and variables → Actions → New repository secret:
   - `APPLE_TEAM_ID`
   - `APP_STORE_CONNECT_KEY_ID`
   - `APP_STORE_CONNECT_ISSUER_ID`
   - `APP_STORE_CONNECT_API_KEY` (the whole text of the `.p8` file)

Each release:

1. Set `versionName` in `ios-release.json` (for example `1.0.9`) and merge to `main`.
2. GitHub → Actions → **Customer iOS Build** → Run workflow → tick
   **Upload a signed build to TestFlight**.
3. After 5–30 minutes the build appears in App Store Connect → TestFlight. Testers install
   it with the TestFlight app; from there it can be submitted for App Store review.

Signing works like Xcode Cloud: the archive is not signed with a local certificate; at
export Apple signs it with a cloud-managed distribution certificate through the API key,
so there is no `.p12` file or password to keep.

App Store listing pages: same as Play, `public/privacy.html` (privacy policy URL) and
in-app account deletion (`src/pages/DeleteAccount.tsx`), which Apple also requires.
