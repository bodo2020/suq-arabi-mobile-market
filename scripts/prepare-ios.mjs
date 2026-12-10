import { copyFile, readFile, writeFile } from 'node:fs/promises';
import plist from 'plist';

/**
 * Applies the Super Marko iOS settings to the generated Xcode project.
 * ios/ is generated (npx cap add ios) and git-ignored, like android/: every
 * native iOS change lives here so a fresh project always gets it.
 *
 * Version: ios-release.json versionName; build number from IOS_BUILD_NUMBER
 * (CI passes the workflow run number, so every upload has a new one).
 */
const appDir = 'ios/App/App';
const infoPath = `${appDir}/Info.plist`;
const pbxPath = 'ios/App/App.xcodeproj/project.pbxproj';
const storyboardPath = `${appDir}/Base.lproj/LaunchScreen.storyboard`;
const iconSource = 'resources/ios/AppIcon-1024.png';
const splashSource = 'resources/ios/splash-2732.png';

const pngSignature = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
for (const file of [iconSource, splashSource]) {
  const bytes = await readFile(file);
  if (bytes.length < 8 || !bytes.subarray(0, 8).equals(pngSignature)) throw new Error(`${file} is not a valid PNG file.`);
}

let infoXml;
try {
  infoXml = await readFile(infoPath, 'utf8');
} catch (error) {
  console.error(`Info.plist was not found at ${infoPath}. Run "npx cap add ios" first.`);
  throw error;
}

const { versionName } = JSON.parse(await readFile('ios-release.json', 'utf8'));
const buildNumber = String(process.env.IOS_BUILD_NUMBER || '1').trim();
if (!/^\d+\.\d+\.\d+$/.test(versionName)) throw new Error(`Invalid iOS versionName: ${versionName}`);
if (!/^\d+$/.test(buildNumber) || Number(buildNumber) < 1) throw new Error(`Invalid iOS build number: ${buildNumber}`);

const info = plist.parse(infoXml);
Object.assign(info, {
  CFBundleDisplayName: 'سوبر ماركو',
  CFBundleDevelopmentRegion: 'ar',
  // Barcode scanning (in-page camera reader) and the photo of a transfer receipt or a returned product.
  NSCameraUsageDescription: 'سوبر ماركو بيستخدم الكاميرا علشان تمسح باركود المنتج أو تصوّر وصل التحويل أو المنتج اللي عاوز ترجّعه.',
  NSPhotoLibraryUsageDescription: 'علشان تختار صورة وصل التحويل أو صورة المنتج من الصور اللي على موبايلك.',
  // Delivery address pin and nearest branch.
  NSLocationWhenInUseUsageDescription: 'علشان نحدد عنوان التوصيل على الخريطة ونعرف أقرب فرع ليك.',
  NSLocationAlwaysAndWhenInUseUsageDescription: 'علشان نحدد عنوان التوصيل على الخريطة ونعرف أقرب فرع ليك.',
  // HTTPS only: no export-compliance questions on every TestFlight upload.
  ITSAppUsesNonExemptEncryption: false,
  UIRequiredDeviceCapabilities: ['arm64'],
  // Portrait phone app, like Android.
  UISupportedInterfaceOrientations: ['UIInterfaceOrientationPortrait'],
});
delete info['UISupportedInterfaceOrientations~ipad'];
await writeFile(infoPath, plist.build(info), 'utf8');

let pbx = await readFile(pbxPath, 'utf8');
const setAll = (key, value) => {
  const pattern = new RegExp(`(\\b${key} = )[^;]+;`, 'g');
  if (!pattern.test(pbx)) throw new Error(`${key} not found in ${pbxPath}.`);
  pbx = pbx.replace(pattern, `$1${value};`);
};
setAll('MARKETING_VERSION', versionName);
setAll('CURRENT_PROJECT_VERSION', buildNumber);
// iPhone only: no iPad layout to maintain and no iPad screenshots for the App Store.
setAll('TARGETED_DEVICE_FAMILY', '1');
await writeFile(pbxPath, pbx, 'utf8');

// App icon: one 1024 px square, no transparency (iOS rounds the corners itself).
await copyFile(iconSource, `${appDir}/Assets.xcassets/AppIcon.appiconset/AppIcon-512@2x.png`);

// Plain brand-green launch screen, like Android: the app intro then draws the mark itself.
for (const name of ['splash-2732x2732.png', 'splash-2732x2732-1.png', 'splash-2732x2732-2.png']) {
  await copyFile(splashSource, `${appDir}/Assets.xcassets/Splash.imageset/${name}`);
}
let storyboard = await readFile(storyboardPath, 'utf8');
storyboard = storyboard.replace(
  /<color key="backgroundColor" systemColor="systemBackgroundColor"\/>/,
  '<color key="backgroundColor" red="0.0" green="0.34901960784313724" blue="0.19215686274509805" alpha="1" colorSpace="custom" customColorSpace="sRGB"/>',
);
await writeFile(storyboardPath, storyboard, 'utf8');

console.log(`iOS project prepared: سوبر ماركو ${versionName} (${buildNumber}), iPhone portrait, brand icon and green launch screen.`);
