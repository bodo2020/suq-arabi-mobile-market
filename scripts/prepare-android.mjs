import { copyFile, mkdir, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';

const manifestPath = 'android/app/src/main/AndroidManifest.xml';
const stylesPath = 'android/app/src/main/res/values/styles.xml';
const brandLogoPath = 'resources/android-brand/super-marko-logo.png';
const resRoot = 'android/app/src/main/res';

const requiredPermissions = [
  'android.permission.CAMERA',
  'android.permission.ACCESS_FINE_LOCATION',
  'android.permission.ACCESS_COARSE_LOCATION',
  'android.permission.POST_NOTIFICATIONS',
];

// Fail the build immediately if the brand file is not a real PNG.
// This protects launcher, top-bar and splash assets from silently shipping corrupted bytes.
const logoBytes = await readFile(brandLogoPath);
const pngSignature = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
if (logoBytes.length < 8 || !logoBytes.subarray(0, 8).equals(pngSignature)) {
  throw new Error(`${brandLogoPath} is not a valid PNG file.`);
}

let manifest;
try {
  manifest = await readFile(manifestPath, 'utf8');
} catch (error) {
  console.error(`AndroidManifest.xml was not found at ${manifestPath}. Run \"npx cap add android\" first.`);
  throw error;
}

// Firebase client config for push notifications. Capacitor applies the google-services
// plugin only when this file exists; without it FCM registration fails. Keep a config
// that is already there (CI writes the GOOGLE_SERVICES_JSON secret first).
const firebaseFallback = 'config/firebase/google-services.customer.json';
const firebaseTarget = 'android/app/google-services.json';
const hasFile = async file => { try { await readFile(file); return true; } catch { return false; } };
if (!(await hasFile(firebaseTarget)) && (await hasFile(firebaseFallback))) {
  await copyFile(firebaseFallback, firebaseTarget);
  console.log('Firebase google-services.json copied for push notifications.');
}

for (const permission of requiredPermissions) {
  if (!manifest.includes(`android:name="${permission}"`)) {
    manifest = manifest.replace(
      /\s*<application\b/,
      `\n    <uses-permission android:name="${permission}" />\n\n    <application`,
    );
  }
}

if (!manifest.includes('android:windowSoftInputMode=')) {
  manifest = manifest.replace(
    'android:exported="true"',
    'android:exported="true"\n            android:windowSoftInputMode="adjustResize"',
  );
}

// The app is designed for portrait phones only: never rotate to landscape.
if (!manifest.includes('android:screenOrientation=')) {
  manifest = manifest.replace(
    'android:exported="true"',
    'android:exported="true"\n            android:screenOrientation="portrait"',
  );
}

// A portrait lock makes Android assume the app REQUIRES a portrait screen, which Play then uses to hide the
// app from some devices (desktop, XR, some tablets). Declare it optional so availability is not restricted.
if (!manifest.includes('android.hardware.screen.portrait')) {
  manifest = manifest.replace(
    /\s*<application\b/,
    '\n    <uses-feature android:name="android.hardware.screen.portrait" android:required="false" />\n\n    <application',
  );
}

// Asking for the camera or location makes Android assume the app REQUIRES a camera with autofocus and GPS,
// and Google Play then hides it from phones and tablets without them (fixed-focus cameras, no GPS chip, ...).
// Barcode scanning and the map pin are optional extras here: typing and choosing an address still work.
for (const feature of [
  'android.hardware.camera',
  'android.hardware.camera.autofocus',
  'android.hardware.camera.any',
  'android.hardware.location',
  'android.hardware.location.gps',
  'android.hardware.location.network',
]) {
  if (!manifest.includes(`android:name="${feature}"`)) {
    manifest = manifest.replace(
      /\s*<application\b/,
      `\n    <uses-feature android:name="${feature}" android:required="false" />\n\n    <application`,
    );
  }
}

// Android 11+ only lets the app see the phone's speech screen when it says so (voice search).
if (!manifest.includes('android.speech.action.RECOGNIZE_SPEECH')) {
  manifest = manifest.replace(
    /\s*<application\b/,
    '\n    <queries>\n        <intent>\n            <action android:name="android.speech.action.RECOGNIZE_SPEECH" />\n        </intent>\n    </queries>\n\n    <application',
  );
}

// Shop links open the app (Android App Links): https://shop.super-marko.workers.dev/... taps in WhatsApp,
// Messages, ... go straight into the app when it is installed, without a "open with" question. Android checks
// https://shop.super-marko.workers.dev/.well-known/assetlinks.json (public/.well-known) for the app's signing
// key; src/components/AppLinkBridge.tsx then opens the same page in the app.
const appLinkHost = 'shop.super-marko.workers.dev';
if (!manifest.includes(`android:host="${appLinkHost}"`)) {
  const appLinkFilter = `
            <intent-filter android:autoVerify="true">
                <action android:name="android.intent.action.VIEW" />
                <category android:name="android.intent.category.DEFAULT" />
                <category android:name="android.intent.category.BROWSABLE" />
                <data android:scheme="https" />
                <data android:host="${appLinkHost}" />
            </intent-filter>`;
  const activityPattern = /(<activity\b[^>]*android:name="(?:\.|com\.elmadawy\.market\.customer\.)MainActivity"[\s\S]*?<\/intent-filter>)/;
  if (!activityPattern.test(manifest)) {
    throw new Error('MainActivity with its launcher intent-filter was not found in AndroidManifest.xml; shop links could not be added.');
  }
  manifest = manifest.replace(activityPattern, `$1${appLinkFilter}`);
}

await writeFile(manifestPath, manifest, 'utf8');

let styles;
try {
  styles = await readFile(stylesPath, 'utf8');
} catch (error) {
  console.error(`styles.xml was not found at ${stylesPath}.`);
  throw error;
}

function upsertItemInStyle(source, styleName, itemName, value) {
  const escapedStyle = styleName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const escapedItem = itemName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const stylePattern = new RegExp(`(<style\\s+name="${escapedStyle}"[^>]*>)([\\s\\S]*?)(<\\/style>)`);
  const match = source.match(stylePattern);
  if (!match) return source;

  const itemPattern = new RegExp(`<item\\s+name="${escapedItem}"[^>]*>[\\s\\S]*?<\\/item>`);
  const replacement = `<item name="${itemName}">${value}</item>`;
  const body = itemPattern.test(match[2])
    ? match[2].replace(itemPattern, replacement)
    : `${match[2]}\n        ${replacement}`;

  return source.replace(stylePattern, `${match[1]}${body}${match[3]}`);
}

const appThemeName = styles.includes('name="AppTheme.NoActionBar"') ? 'AppTheme.NoActionBar' : 'AppTheme';
styles = upsertItemInStyle(styles, appThemeName, 'android:windowOptOutEdgeToEdgeEnforcement', 'true');
styles = upsertItemInStyle(styles, appThemeName, 'android:statusBarColor', '#E6F9EE');
// Brand green like the launch intro; the app then matches it to the page (NavigationBarPlugin).
styles = upsertItemInStyle(styles, appThemeName, 'android:navigationBarColor', '#005931');
styles = upsertItemInStyle(styles, appThemeName, 'android:windowLightStatusBar', 'true');
styles = upsertItemInStyle(styles, appThemeName, 'android:windowLightNavigationBar', 'false');
styles = upsertItemInStyle(styles, appThemeName, 'android:enforceStatusBarContrast', 'false');
styles = upsertItemInStyle(styles, appThemeName, 'android:enforceNavigationBarContrast', 'false');

// Configure both legacy and Android 12+ splash APIs on Capacitor's launch theme.
if (styles.includes('name="AppTheme.NoActionBarLaunch"')) {
  styles = upsertItemInStyle(styles, 'AppTheme.NoActionBarLaunch', 'android:background', '@drawable/elmadawy_splash');
  styles = upsertItemInStyle(styles, 'AppTheme.NoActionBarLaunch', 'windowSplashScreenBackground', '@color/elmadawy_splash_background');
  // Plain green native splash (no logo): the app intro assembles the mark itself.
  styles = upsertItemInStyle(styles, 'AppTheme.NoActionBarLaunch', 'windowSplashScreenAnimatedIcon', '@drawable/elmadawy_splash_empty');
  styles = upsertItemInStyle(styles, 'AppTheme.NoActionBarLaunch', 'postSplashScreenTheme', '@style/AppTheme.NoActionBar');
  // Brand green from the first frame: status and navigation bars match the splash.
  styles = upsertItemInStyle(styles, 'AppTheme.NoActionBarLaunch', 'android:statusBarColor', '@color/elmadawy_splash_background');
  styles = upsertItemInStyle(styles, 'AppTheme.NoActionBarLaunch', 'android:navigationBarColor', '@color/elmadawy_splash_background');
  styles = upsertItemInStyle(styles, 'AppTheme.NoActionBarLaunch', 'android:windowLightStatusBar', 'false');
  styles = upsertItemInStyle(styles, 'AppTheme.NoActionBarLaunch', 'android:windowLightNavigationBar', 'false');
}
await writeFile(stylesPath, styles, 'utf8');

const colorsPath = path.join(resRoot, 'values', 'colors.xml');
let colors = '';
try {
  colors = await readFile(colorsPath, 'utf8');
} catch {
  colors = '<resources>\n</resources>\n';
}

const upsertColor = (name, value) => {
  const pattern = new RegExp(`<color\\s+name="${name}"[^>]*>[^<]*<\\/color>`);
  const replacement = `<color name="${name}">${value}</color>`;
  if (pattern.test(colors)) {
    colors = colors.replace(pattern, replacement);
  } else {
    colors = colors.replace('</resources>', `    ${replacement}\n</resources>`);
  }
};
upsertColor('elmadawy_icon_background', '#005931');
upsertColor('elmadawy_splash_background', '#005931');
await writeFile(colorsPath, colors, 'utf8');

// Remove every default Capacitor launcher bitmap so Android cannot select a stale density asset.
const densities = ['mdpi', 'hdpi', 'xhdpi', 'xxhdpi', 'xxxhdpi'];
for (const density of densities) {
  const dir = path.join(resRoot, `mipmap-${density}`);
  for (const file of [
    'ic_launcher.webp',
    'ic_launcher_round.webp',
    'ic_launcher.png',
    'ic_launcher_round.png',
  ]) {
    await rm(path.join(dir, file), { force: true });
  }
}

const mipmapNodpiDir = path.join(resRoot, 'mipmap-nodpi');
const adaptiveDir = path.join(resRoot, 'mipmap-anydpi-v26');
const drawableNodpiDir = path.join(resRoot, 'drawable-nodpi');
const drawableDir = path.join(resRoot, 'drawable');
await mkdir(mipmapNodpiDir, { recursive: true });
await mkdir(adaptiveDir, { recursive: true });
await mkdir(drawableNodpiDir, { recursive: true });
await mkdir(drawableDir, { recursive: true });

await copyFile(brandLogoPath, path.join(mipmapNodpiDir, 'ic_launcher.png'));
await copyFile(brandLogoPath, path.join(mipmapNodpiDir, 'ic_launcher_round.png'));
await copyFile(brandLogoPath, path.join(drawableNodpiDir, 'elmadawy_logo_source.png'));

// Give adaptive launchers a little breathing room so the supplied rounded artwork is never clipped.
const launcherForegroundXml = `<?xml version="1.0" encoding="utf-8"?>\n<inset xmlns:android="http://schemas.android.com/apk/res/android" android:inset="10%">\n    <bitmap android:src="@drawable/elmadawy_logo_source" android:gravity="fill" />\n</inset>\n`;
await writeFile(path.join(drawableDir, 'elmadawy_launcher_foreground.xml'), launcherForegroundXml, 'utf8');

const adaptiveIcon = `<?xml version="1.0" encoding="utf-8"?>\n<adaptive-icon xmlns:android="http://schemas.android.com/apk/res/android">\n    <background android:drawable="@color/elmadawy_icon_background" />\n    <foreground android:drawable="@drawable/elmadawy_launcher_foreground" />\n</adaptive-icon>\n`;
await writeFile(path.join(adaptiveDir, 'ic_launcher.xml'), adaptiveIcon, 'utf8');
await writeFile(path.join(adaptiveDir, 'ic_launcher_round.xml'), adaptiveIcon, 'utf8');

// Remove Capacitor's generated portrait/landscape splash PNGs. They are more specific than
// drawable/splash.xml and were overriding the custom logo on real devices.
const resourceDirs = await readdir(resRoot, { withFileTypes: true });
for (const entry of resourceDirs) {
  if (!entry.isDirectory() || !entry.name.startsWith('drawable-')) continue;
  if (entry.name === 'drawable-nodpi') continue;
  await rm(path.join(resRoot, entry.name, 'splash.png'), { force: true });
}
await rm(path.join(drawableDir, 'splash.png'), { force: true });
await rm(path.join(drawableDir, 'splash.xml'), { force: true });

// The native splash is deliberately static; React animates the same mark right
// after WebView mount. White/gold "on green" version of the official mark,
// centred in a 288dp canvas: Android 12+ shows the middle 192dp circle, so the
// whole bag stays visible and large. Keep the launcher badge unchanged.
const markPaths = [
  ['#FFC120', 'M8,23.0552 V107.166 C8,116.555 15.6112,124.166 25,124.166 H84.2226', ''],
  ['#FFFFFF', 'M8,22.6663 H96.0005 C105.389,22.6663 113.001,30.2775 113.001,39.6663 V148.666', ''],
  ['#FFC120', 'M84.2205,124.182 L113.001,148.667', ''],
  ['#FFC120', 'M38.3335,63.8893 C38.3335,87.2226 82.2782,89.1671 82.2782,63.8893', ' android:strokeLineJoin="round"'],
  ['#FFFFFF', 'M82.2782,22.2364 C82.2782,-1.09694 38.3335,-3.04139 38.3335,22.2364', ''],
].map(([color, d, extra]) => `        <path android:fillColor="@android:color/transparent" android:strokeColor="${color}" android:strokeWidth="9.5" android:strokeLineCap="round"${extra} android:pathData="${d}" />`).join('\n');
// Mark box is 121x161 (plus stroke); scale 0.70 -> ~85x113, centred in 288.
// Must match .brand-intro__mark in brand-motion.css (84x111.5).
const nativeSplashMark = `<?xml version="1.0" encoding="utf-8"?>
<vector xmlns:android="http://schemas.android.com/apk/res/android" android:width="288dp" android:height="288dp" android:viewportWidth="288" android:viewportHeight="288">
    <group android:translateX="101.6" android:translateY="93" android:scaleX="0.70" android:scaleY="0.70">
${markPaths}
    </group>
</vector>
`;
await writeFile(path.join(drawableDir, 'elmadawy_splash_mark.xml'), nativeSplashMark, 'utf8');
// Android 12+ icon: the canvas above already has the right padding.
const splashIconXml = `<?xml version="1.0" encoding="utf-8"?>\n<inset xmlns:android="http://schemas.android.com/apk/res/android" android:drawable="@drawable/elmadawy_splash_mark" android:inset="0dp" />\n`;
await writeFile(path.join(drawableDir, 'elmadawy_splash_icon.xml'), splashIconXml, 'utf8');

const splashBackgroundXml = `<?xml version="1.0" encoding="utf-8"?>\n<layer-list xmlns:android="http://schemas.android.com/apk/res/android">\n    <item android:drawable="@color/elmadawy_splash_background" />\n</layer-list>\n`;
// Transparent icon for the Android 12+ splash, which always requires one.
const splashEmptyXml = `<?xml version="1.0" encoding="utf-8"?>\n<shape xmlns:android="http://schemas.android.com/apk/res/android" android:shape="rectangle">\n    <solid android:color="@android:color/transparent" />\n    <size android:width="288dp" android:height="288dp" />\n</shape>\n`;
await writeFile(path.join(drawableDir, 'elmadawy_splash_empty.xml'), splashEmptyXml, 'utf8');
await writeFile(path.join(drawableDir, 'elmadawy_splash.xml'), splashBackgroundXml, 'utf8');

console.log('Android brand assets verified and applied: Super Marko launcher icon, adaptive icon, plain green splash screen, portrait lock and notification permission are active.');
