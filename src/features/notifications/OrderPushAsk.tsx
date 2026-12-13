import { useEffect, useState } from 'react';
import { BellRing } from 'lucide-react';
import { useQueryClient } from '@tanstack/react-query';
import BrandLoader from '@/components/ui/BrandLoader';
import { useUser } from '@/contexts/UserContext';
import { setMyNotificationTopics } from '@/services/notificationCenterV2';
import { getNativePushPermission, requestCustomerPushPermissionAndRegister } from '@/services/pushNotifications';
import {
  ORDER_PUSH_ASK_KEY,
  parseOrderPushAskRecord,
  shouldShowOrderPushAsk,
  type OrderPushAskRecord,
} from './contract';
import { notificationKeys } from './queryKeys';
import { useNotificationTopics } from './useNotificationData';

type Permission = 'granted' | 'denied' | 'prompt' | 'unsupported' | 'loading';

function readRecord(): OrderPushAskRecord | null {
  try {
    return parseOrderPushAskRecord(window.localStorage.getItem(ORDER_PUSH_ASK_KEY));
  } catch {
    return null;
  }
}

function writeRecord(answer: OrderPushAskRecord['answer']) {
  try {
    window.localStorage.setItem(ORDER_PUSH_ASK_KEY, JSON.stringify({ answer, at: Date.now() }));
  } catch {
    // private mode: the ask may show again after the next order, nothing breaks
  }
}

const HINT = 'فعّل الإشعارات من مركز الإشعارات عشان يوصلك تنبيه أول ما حالة طلبك تتغير.';

/**
 * Order-success screen: «نبلّغك لما طلبك يخرج ويوصل؟». Replaces the OS prompt that used to show at sign-in.
 * «أيوه» asks the phone for permission for order updates only (offers stay off);
 * «مش دلوقتي» is remembered. Once per install, and only while the phone can still ask.
 */
export default function OrderPushAsk() {
  const { user } = useUser();
  const queryClient = useQueryClient();
  const topics = useNotificationTopics();
  const [permission, setPermission] = useState<Permission>('loading');
  const [record, setRecord] = useState<OrderPushAskRecord | null>(readRecord);
  const [busy, setBusy] = useState(false);
  const [answered, setAnswered] = useState<'granted' | 'later' | 'denied' | null>(null);

  useEffect(() => {
    let alive = true;
    void getNativePushPermission()
      .then(result => { if (alive) setPermission(result); })
      .catch(() => { if (alive) setPermission('unsupported'); });
    return () => { alive = false; };
  }, []);

  const yes = async () => {
    if (busy) return;
    setBusy(true);
    try {
      const result = await requestCustomerPushPermissionAndRegister().catch(() => 'denied' as const);
      writeRecord('yes');
      setRecord({ answer: 'yes', at: Date.now() });
      setPermission(result === 'granted' ? 'granted' : result === 'unsupported' ? 'unsupported' : 'denied');
      setAnswered(result === 'granted' ? 'granted' : 'denied');
      // Order updates need the server's push switch too; only turn it back on, never touch offers.
      if (result === 'granted' && user?.id && topics.data?.push_enabled === false) {
        const next = await setMyNotificationTopics({ push_enabled: true }, 'onboarding').catch(() => null);
        if (next) queryClient.setQueryData(notificationKeys.topics(user.id), next);
      }
    } finally {
      setBusy(false);
    }
  };

  const later = () => {
    writeRecord('later');
    setRecord({ answer: 'later', at: Date.now() });
    setAnswered('later');
  };

  if (permission === 'loading') return null;

  if (answered === 'granted') {
    return (
      <div className="flex items-center gap-3 rounded-[22px] border border-[#d6eee0] bg-[#f1faf4] p-4 text-right" role="status">
        <BellRing size={20} className="shrink-0 text-[#005931]" />
        <p className="text-xs leading-6 text-[#1f4d36]">تمام، هنبلّغك أول ما طلبك يخرج ويوصل.</p>
      </div>
    );
  }

  if (shouldShowOrderPushAsk({ permission, record })) {
    return (
      <section className="rounded-[22px] border border-[#d6eee0] bg-[#f1faf4] p-4 text-right" aria-labelledby="order-push-ask-title">
        <div className="flex items-center gap-3">
          <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-[#005931] text-[#FFC120]"><BellRing size={19} aria-hidden="true" /></span>
          <p id="order-push-ask-title" className="text-sm font-black text-[#10241a]">نبلّغك لما طلبك يخرج ويوصل؟</p>
        </div>
        <div className="mt-3 flex gap-2">
          <button
            type="button"
            onClick={() => void yes()}
            disabled={busy}
            className="inline-flex min-h-10 flex-1 items-center justify-center gap-2 rounded-xl bg-[#005931] px-4 text-sm font-bold text-white disabled:opacity-70"
          >
            {busy && <BrandLoader size="sm" tone="onGreen" />}
            أيوه
          </button>
          <button
            type="button"
            onClick={later}
            disabled={busy}
            className="inline-flex min-h-10 flex-1 items-center justify-center rounded-xl bg-white px-4 text-sm font-bold text-[#005931] ring-1 ring-[#d6eee0]"
          >
            مش دلوقتي
          </button>
        </div>
      </section>
    );
  }

  // Already allowed: nothing to say. Otherwise keep the quiet pointer to the notification center.
  if (permission === 'granted' || answered === 'later') return null;
  return (
    <div className="flex items-center gap-3 rounded-[22px] border border-[#d6eee0] bg-[#f1faf4] p-4 text-right">
      <BellRing size={20} className="shrink-0 text-[#005931]" />
      <p className="text-xs leading-6 text-[#1f4d36]">{HINT}</p>
    </div>
  );
}
