# Google Play release (سوبر ماركو)

## 1. Create the upload key (once)

Run in a terminal on your machine. You choose the passwords; nobody else needs them.

```powershell
mkdir "$env:USERPROFILE\super-marko-signing"
& "C:\Program Files\Java\jdk-21\bin\keytool.exe" -genkeypair -v -keystore "$env:USERPROFILE\super-marko-signing\super-marko-upload.jks" -alias super-marko -keyalg RSA -keysize 2048 -validity 10000
```

Then create `%USERPROFILE%\super-marko-signing\release.properties` (Notepad is fine):

```properties
storeFile=super-marko-upload.jks
storePassword=YOUR_STORE_PASSWORD
keyAlias=super-marko
keyPassword=YOUR_KEY_PASSWORD
```

**Back up the whole `super-marko-signing` folder** (USB / Google Drive) and keep the passwords
somewhere safe. With Play App Signing this is only the *upload* key: if it is ever lost, Play
support can reset it, but that takes days.

The folder can be elsewhere: set the environment variable `SUPER_MARKO_SIGNING` to the full
path of `release.properties`.

## 2. Build the Play bundle

```bash
npm run android:release
```

The file to upload is copied to **`Desktop\Super Marko releases\SuperMarko-<versionName>-v<versionCode>.aab`** (OneDrive Desktop when it exists); the command prints the exact path. The original stays at `android/app/build/outputs/bundle/release/app-release.aab`.

## 3. Every new upload

Increase `versionCode` (1 → 2 → 3 …) in `android-release.json`, and update `versionName`
(what customers see, e.g. `1.0.1`). Play rejects a bundle whose `versionCode` was used before.

## 4. Shop links open the app (Android App Links)

`https://shop.super-marko.workers.dev/...` links (product shares included) open the installed app directly:

- The app declares the host with `android:autoVerify="true"` (added by `scripts/prepare-android.mjs`); `src/components/AppLinkBridge.tsx` opens the same page in the app (`@capacitor/app` launch URL / `appUrlOpen`).
- Android checks `https://shop.super-marko.workers.dev/.well-known/assetlinks.json` (`public/.well-known/assetlinks.json`) when the app is installed or updated. It lists the Play App Signing keys (Play Console › Test and release › App integrity › App signing, incl. the "Digital Asset Links JSON" snippet) and the upload key (so test APKs from `Desktop\APK builds` work too). If Play's signing key changes, add the new SHA-256 there and redeploy the website.
- **Deploy the website before publishing a release with this feature** (`npm run build && npx wrangler deploy`), or Android cannot verify the link and opens it in the browser.
- Without the app, Android browsers on the website go to Google Play (inline script in `index.html`; `?web=1` or "كمّل من الموقع" keeps the website).
- Check on a phone: `adb shell pm get-app-links com.elmadawy.market.customer` should show `shop.super-marko.workers.dev: verified`.
