// Utility functions for URL handling
import { Capacitor } from '@capacitor/core';

/**
 * Public address of the customer website (Cloudflare). Shared product links
 * point here: Android opens them in the app (App Links, see
 * public/.well-known/assetlinks.json), and phones without the app get the website,
 * which sends Android visitors to Google Play (index.html).
 */
export const PUBLIC_SITE_URL = (
  (import.meta.env.VITE_PUBLIC_SITE_URL as string | undefined)?.trim() || 'https://shop.super-marko.workers.dev'
).replace(/\/+$/, '');

/** The Vite dev server on this computer. The app itself also runs on https://localhost, so check native first. */
const isLocalDevServer = (): boolean => {
  if (typeof window === 'undefined' || Capacitor.isNativePlatform()) return false;
  return window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1';
};

/**
 * Base URL for links people share or search engines index.
 * The public website everywhere (also inside the app), the local origin only during development.
 */
export const getBaseUrl = (): string => (isLocalDevServer() ? window.location.origin : PUBLIC_SITE_URL);

/**
 * Get the current page URL with the correct base URL
 */
export const getCurrentUrl = (): string => {
  if (typeof window === 'undefined') return PUBLIC_SITE_URL;
  return `${getBaseUrl()}${window.location.pathname}${window.location.search}`;
};

/**
 * Build a full URL with the correct base URL
 */
export const buildUrl = (path: string): string => {
  const baseUrl = getBaseUrl();
  const cleanPath = path.startsWith('/') ? path : `/${path}`;
  return `${baseUrl}${cleanPath}`;
};
