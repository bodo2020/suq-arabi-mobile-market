import { useCallback, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { useUser } from '@/contexts/UserContext';
import { useToast } from '@/hooks/use-toast';
import { setMyNotificationTopics } from '@/services/notificationCenterV2';
import { getNativePushPermission, requestCustomerPushPermissionAndRegister } from '@/services/pushNotifications';
import {
  acceptedRecord,
  parseOffersPromptRecord,
  snoozeRecord,
  type OffersPromptRecord,
} from './offersPromptPolicy';
import { notificationKeys } from './queryKeys';

const storageKey = (scope: 'sheet' | 'banner', userId: string) => `supermarko.offers-optin.${scope}.v1:${userId}`;

export function readOffersPromptRecord(scope: 'sheet' | 'banner', userId: string | undefined): OffersPromptRecord | null {
  if (!userId) return null;
  try {
    return parseOffersPromptRecord(localStorage.getItem(storageKey(scope, userId)));
  } catch {
    return null;
  }
}

function writeRecord(scope: 'sheet' | 'banner', userId: string, record: OffersPromptRecord) {
  try {
    localStorage.setItem(storageKey(scope, userId), JSON.stringify(record));
  } catch {
    // private mode: the ask may come back next launch, nothing breaks
  }
}

/**
 * «أيوه، بلّغني» turns on the offers category first, and only then asks Android for the
 * notification permission (if it was never asked). «مش دلوقتي» only snoozes on this device.
 */
export function useOffersOptIn(scope: 'sheet' | 'banner') {
  const { user } = useUser();
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const [busy, setBusy] = useState(false);
  const userId = user?.id;

  const accept = useCallback(async (): Promise<boolean> => {
    if (!userId || busy) return false;
    setBusy(true);
    try {
      // The sheet only shows after the first delivered order; the banner lives on the Offers page.
      const topics = await setMyNotificationTopics({ offers: true }, scope === 'sheet' ? 'first_order_thanks' : 'app_settings');
      queryClient.setQueryData(notificationKeys.topics(userId), topics);
      writeRecord('sheet', userId, acceptedRecord(readOffersPromptRecord('sheet', userId)));
      writeRecord('banner', userId, acceptedRecord(readOffersPromptRecord('banner', userId)));

      let permission = await getNativePushPermission().catch(() => 'unsupported' as const);
      if (permission === 'prompt') {
        permission = await requestCustomerPushPermissionAndRegister().catch(() => 'denied' as const);
      }
      toast({
        title: 'تمام، هنبلّغك بالعروض',
        description: permission === 'denied'
          ? 'إشعارات الموبايل مقفولة، فهتلاقي العروض جوه التطبيق في صفحة الإشعارات.'
          : 'تقدر تقفلها في أي وقت من إعدادات الإشعارات.',
      });
      return true;
    } catch {
      toast({ title: 'معرفناش نحفظ اختيارك', description: 'جرّب تاني بعد شوية.', variant: 'destructive' });
      return false;
    } finally {
      setBusy(false);
    }
  }, [busy, queryClient, scope, toast, userId]);

  const snooze = useCallback(() => {
    if (!userId) return;
    writeRecord(scope, userId, snoozeRecord(readOffersPromptRecord(scope, userId)));
  }, [scope, userId]);

  return { accept, snooze, busy };
}
