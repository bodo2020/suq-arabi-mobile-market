package com.elmadawy.market.customer;

import android.app.Activity;
import android.view.View;
import android.webkit.WebView;

import androidx.core.view.ViewCompat;
import androidx.core.view.WindowInsetsCompat;

import com.getcapacitor.Bridge;
import com.getcapacitor.WebViewListener;

import java.util.Locale;

/**
 * The page draws under the Android navigation bar (edge-to-edge) and lifts the
 * bottom tab bar, the cart button and sheets by the bottom safe area. Some phones
 * with the 3-button bar (back / home / recents) hand the page a 0 bottom inset
 * while the buttons are still drawn over it, so the tab bar sat under them.
 *
 * This reads the navigation bar straight from the window and gives the page
 * --native-nav-bottom (CSS px). src/index.css takes the larger of it and
 * Capacitor's --safe-area-inset-bottom, so phones that already report the inset
 * correctly look exactly as before.
 */
final class NavigationBarInset {

    private static final String SCRIPT =
        "try{document.documentElement.style.setProperty('--native-nav-bottom','%dpx')}catch(e){}";

    private final Activity activity;
    private final Bridge bridge;
    private int lastInjectedDp = -1;

    private NavigationBarInset(Activity activity, Bridge bridge) {
        this.activity = activity;
        this.bridge = bridge;
    }

    static void install(Activity activity, Bridge bridge) {
        if (activity == null || bridge == null || bridge.getWebView() == null) return;
        new NavigationBarInset(activity, bridge).attach();
    }

    private void attach() {
        WebView webView = bridge.getWebView();
        // Capacitor's SystemBars listener sits on the window's decor view; listening one
        // level above the WebView sees every inset change after it, and returning the
        // insets untouched keeps the WebView's own safe-area handling as it was.
        View host = webView.getParent() instanceof View ? (View) webView.getParent() : webView.getRootView();
        ViewCompat.setOnApplyWindowInsetsListener(host, (v, insets) -> {
            update();
            return insets;
        });
        // A page load starts with a fresh <html>, so give it the value again.
        bridge.addWebViewListener(new WebViewListener() {
            @Override
            public void onPageLoaded(WebView view) {
                lastInjectedDp = -1;
                update();
            }
        });
        host.post(() -> ViewCompat.requestApplyInsets(host));
    }

    private void update() {
        View decor = activity.getWindow().getDecorView();
        WindowInsetsCompat root = ViewCompat.getRootWindowInsets(decor);
        if (root == null) return;

        int bottomPx = 0;
        // With the keyboard open the keyboard covers the navigation bar area and the
        // window is already resized above it: nothing extra to clear. Checked by its
        // height, not isVisible(), which some phones keep true after it closes.
        if (root.getInsets(WindowInsetsCompat.Type.ime()).bottom <= 0) {
            int navigationBars = root.getInsets(WindowInsetsCompat.Type.navigationBars()).bottom;
            int tappable = root.getInsets(WindowInsetsCompat.Type.tappableElement()).bottom;
            int navigationBarsAlways = 0;
            try {
                navigationBarsAlways = root.getInsetsIgnoringVisibility(WindowInsetsCompat.Type.navigationBars()).bottom;
            } catch (RuntimeException ignored) {
                // Not offered on this phone: the two values above are enough.
            }
            bottomPx = Math.max(navigationBars, Math.max(tappable, navigationBarsAlways));
            // On old WebViews Capacitor pads the window itself instead of the page.
            bottomPx = Math.max(0, bottomPx - decor.getPaddingBottom());
        }

        float density = activity.getResources().getDisplayMetrics().density;
        int bottomDp = Math.round(bottomPx / density);
        if (bottomDp == lastInjectedDp) return;
        lastInjectedDp = bottomDp;
        WebView webView = bridge.getWebView();
        if (webView != null) {
            webView.post(() -> webView.evaluateJavascript(String.format(Locale.US, SCRIPT, bottomDp), null));
        }
    }
}
