import { useEffect } from 'react';
import { Capacitor } from '@capacitor/core';
import { appNavigate } from '@/lib/appNavigation';
import { appPathFromLink } from '@/lib/appLinks';

// The launch link is opened once per app start, not again on every remount.
let launchUrlHandled = false;

const openLink = (url: string | undefined) => {
  const path = appPathFromLink(url);
  if (!path) return;
  const current = `${window.location.pathname}${window.location.search}`;
  if (path !== current) appNavigate(path);
};

/**
 * A shop link (https://shop.super-marko.workers.dev/product/<id>) tapped in
 * WhatsApp, Messages, ... opens the installed app (Android App Links); this
 * opens the same page inside the app. Cold start: the launch URL. App already
 * running: the appUrlOpen event. Mount inside the router, after NavigationBridge.
 */
export default function AppLinkBridge() {
  useEffect(() => {
    if (!Capacitor.isNativePlatform()) return;
    let cancelled = false;
    let removeListener: (() => void) | null = null;

    void import('@capacitor/app')
      .then(async ({ App }) => {
        if (cancelled) return;
        const handle = await App.addListener('appUrlOpen', event => openLink(event.url));
        if (cancelled) { void handle.remove(); return; }
        removeListener = () => { void handle.remove(); };
        if (launchUrlHandled) return;
        launchUrlHandled = true;
        const launch = await App.getLaunchUrl();
        if (!cancelled) openLink(launch?.url);
      })
      .catch(() => { /* An app build without the App plugin: links open the home screen. */ });

    return () => {
      cancelled = true;
      removeListener?.();
    };
  }, []);

  return null;
}
