import { Capacitor, registerPlugin } from '@capacitor/core';

type VoiceSearchPlugin = {
  available(): Promise<{ available: boolean }>;
  listen(): Promise<{ text: string | null; alternatives?: string[] }>;
};

const VoiceSearch = registerPlugin<VoiceSearchPlugin>('VoiceSearch');
let cached: Promise<boolean> | null = null;

/** Android app with a speech app on the phone (android-native/VoiceSearchPlugin.java). Website and older builds: false. */
export function voiceSearchAvailable(): Promise<boolean> {
  if (Capacitor.getPlatform() !== 'android' || !Capacitor.isPluginAvailable('VoiceSearch')) return Promise.resolve(false);
  cached ??= VoiceSearch.available().then(r => r.available).catch(() => false);
  return cached;
}

/** What the shopper said (best guess), or null when they closed the speech screen. */
export async function listenForSearch(): Promise<string | null> {
  try {
    const { text } = await VoiceSearch.listen();
    return text?.trim() || null;
  } catch {
    return null;
  }
}
