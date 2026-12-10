import { Capacitor } from '@capacitor/core';

export type ShareLinkResult = 'shared' | 'copied' | 'cancelled' | 'failed';

const isCancel = (error: unknown): boolean => {
  const name = (error as { name?: string })?.name;
  const message = String((error as { message?: string })?.message || error || '');
  return name === 'AbortError' || /cancel|abort/i.test(message);
};

/**
 * Opens the phone's share sheet (WhatsApp, Messenger, ...) with a link.
 * The app uses the native sheet (Android's WebView has no navigator.share);
 * browsers use the Web Share API; anything else copies the link.
 */
export async function shareLink({ title, text, url }: { title: string; text?: string; url: string }): Promise<ShareLinkResult> {
  if (Capacitor.isNativePlatform()) {
    try {
      const { Share } = await import('@capacitor/share');
      await Share.share({ title, text: text || title, url, dialogTitle: 'مشاركة' });
      return 'shared';
    } catch (error) {
      if (isCancel(error)) return 'cancelled';
      // An old app build without the share plugin: copy the link instead.
    }
  } else if (typeof navigator !== 'undefined' && navigator.share) {
    try {
      await navigator.share({ title, text, url });
      return 'shared';
    } catch (error) {
      if (isCancel(error)) return 'cancelled';
    }
  }

  try {
    await navigator.clipboard.writeText(url);
    return 'copied';
  } catch {
    return 'failed';
  }
}
