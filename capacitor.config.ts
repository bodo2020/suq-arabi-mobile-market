import type { CapacitorConfig } from '@capacitor/cli';

const liveReloadUrl = process.env.CAPACITOR_SERVER_URL?.trim();

const config: CapacitorConfig = {
  appId: 'com.elmadawy.market.customer',
  appName: 'سوبر ماركو',
  webDir: 'dist',
  appendUserAgent: 'ElmadawyCustomer/1.2.156',
  // Green WebView before the page paints: no white flash after the splash.
  backgroundColor: '#005931',
  plugins: {
    // Android 16 is edge-to-edge: the page draws under the system bars and
    // pads itself with --safe-area-inset-* (injected with the right values,
    // also on older Android WebViews where env() is wrong).
    SystemBars: {
      insetsHandling: 'css',
    },
    // Live updates (Capgo) stay off until a channel is configured; see
    // src/lib/liveUpdates.ts. No calls to Capgo servers while off.
    CapacitorUpdater: {
      autoUpdate: false,
      statsUrl: '',
      channelUrl: '',
    },
  },
  ios: {
    // Left out on iPhone:
    // - ML Kit barcode scanning: iPhone uses the in-page camera reader
    //   (src/lib/nativeBarcode.ts is Android-only), and ML Kit has no Swift
    //   Package, so the iOS project stays on Swift Package Manager.
    // - Push notifications: need an APNs key and the iOS Firebase setup
    //   first; until then the app simply has no push on iPhone.
    includePlugins: [
      '@capacitor/geolocation',
      '@capacitor/haptics',
      '@capacitor/network',
      '@capacitor/status-bar',
      '@capawesome/capacitor-app-update',
      '@capgo/capacitor-updater',
    ],
  },
  server: liveReloadUrl
    ? {
        url: liveReloadUrl,
        cleartext: liveReloadUrl.startsWith('http://'),
        androidScheme: 'https',
      }
    : {
        androidScheme: 'https',
      },
};

export default config;
