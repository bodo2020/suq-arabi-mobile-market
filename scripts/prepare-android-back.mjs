import { copyFile, mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';

const mainActivityPath = 'android/app/src/main/java/com/elmadawy/market/customer/MainActivity.java';
await mkdir(path.dirname(mainActivityPath), { recursive: true });

const mainActivity = `package com.elmadawy.market.customer;

import android.app.AlertDialog;
import android.os.Bundle;
import android.webkit.WebView;

import androidx.activity.EdgeToEdge;
import androidx.activity.OnBackPressedCallback;

import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    @Override
    public void onCreate(Bundle savedInstanceState) {
        // SMS code autofill on the OTP screens (Google SMS User Consent), see android-native/SmsCodePlugin.java
        registerPlugin(SmsCodePlugin.class);
        // Search by voice through the phone's own speech screen, see android-native/VoiceSearchPlugin.java
        registerPlugin(VoiceSearchPlugin.class);
        super.onCreate(savedInstanceState);
        // Android 16 always draws the app under the status and navigation bars;
        // the page pads itself with the safe-area insets (Capacitor SystemBars, css mode).
        // After super.onCreate: Capacitor switches from the splash theme there, and
        // touching the window earlier would keep the splash theme's title bar.
        EdgeToEdge.enable(this);
        // Phones that report no bottom inset while drawing back/home/recents over the
        // page: measure the navigation bar ourselves, see android-native/NavigationBarInset.java
        NavigationBarInset.install(this, getBridge());

        // Android draws its own scroll indicator (and on some phones a light
        // track) on the WebView, even with CSS scrollbars hidden; it showed as
        // a white line on the launch intro and at the screen edge.
        WebView appWebView = getBridge() != null ? getBridge().getWebView() : null;
        if (appWebView != null) {
            appWebView.setVerticalScrollBarEnabled(false);
            appWebView.setHorizontalScrollBarEnabled(false);
            // The phone's font size still enlarges the text, but only up to 115%: past that the cards and bars break.
            float fontScale = Math.min(getResources().getConfiguration().fontScale, 1.15f);
            appWebView.getSettings().setTextZoom(Math.round(fontScale * 100));
        }

        getOnBackPressedDispatcher().addCallback(this, new OnBackPressedCallback(true) {
            @Override
            public void handleOnBackPressed() {
                WebView webView = getBridge() != null ? getBridge().getWebView() : null;
                if (webView != null && webView.canGoBack()) {
                    webView.goBack();
                    return;
                }
                showExitConfirmation();
            }
        });
    }

    private void showExitConfirmation() {
        if (isFinishing()) return;

        new AlertDialog.Builder(this)
            .setTitle("الخروج من التطبيق")
            .setMessage("هل تريد الخروج من البرنامج؟")
            .setNegativeButton("إلغاء", null)
            .setPositiveButton("خروج", (dialog, which) -> {
                dialog.dismiss();
                finishAffinity();
            })
            .show();
    }
}
`;

await writeFile(mainActivityPath, mainActivity, 'utf8');
await copyFile('android-native/SmsCodePlugin.java', path.join(path.dirname(mainActivityPath), 'SmsCodePlugin.java'));
await copyFile('android-native/VoiceSearchPlugin.java', path.join(path.dirname(mainActivityPath), 'VoiceSearchPlugin.java'));
await copyFile('android-native/NavigationBarInset.java', path.join(path.dirname(mainActivityPath), 'NavigationBarInset.java'));
// SmsCodePlugin needs Google's SMS Retriever / User Consent library. Release builds also get it from
// prepare-android-release.mjs; adding it here keeps every build (CI debug APK included) compiling.
const appGradlePath = 'android/app/build.gradle';
const smsDependency = 'com.google.android.gms:play-services-auth-api-phone:18.1.0';
const appGradle = await readFile(appGradlePath, 'utf8');
if (!appGradle.includes('play-services-auth-api-phone')) {
  await writeFile(appGradlePath, appGradle.replace(/\ndependencies\s*\{/, match => `${match}\n    implementation "${smsDependency}"`), 'utf8');
}
console.log('Android hardware back behavior applied: WebView history first, exit confirmation at root.');
