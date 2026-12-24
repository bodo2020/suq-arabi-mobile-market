import React, { useEffect, useMemo, useRef, useState } from 'react';
import { RefreshCw, WifiOff } from 'lucide-react';
import { hasDeviceCache } from '@/lib/deviceQueryCache';
import { inertWhen } from '@/lib/inert';
import { watchNetwork } from '@/lib/nativeFeel';

interface AddressGuardProps { children: React.ReactNode; }

/** Moving between Wi-Fi and mobile data drops the connection for a moment; only a real cut covers the app. */
const GRACE_MS = 1500;

/**
 * The shop needs a connection: without one the "no internet" screen covers the
 * app. The page underneath stays as it was, so a checkout form or a place in a
 * long list is still there when the connection comes back.
 */
const AddressGuard: React.FC<AddressGuardProps> = ({ children }) => {
  const [blocked, setBlocked] = useState(() => typeof navigator !== 'undefined' && !navigator.onLine);
  const [stillOffline, setStillOffline] = useState(false);
  const hasCache = useMemo(() => hasDeviceCache(), []);
  // Opened without a connection: nothing has loaded yet, so start again once there is one.
  const startedOffline = useRef(blocked);
  const screenRef = useRef<HTMLElement>(null);

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | null = null;
    const stop = watchNetwork(online => {
      if (timer) { clearTimeout(timer); timer = null; }
      if (!online) { timer = setTimeout(() => setBlocked(true), GRACE_MS); return; }
      if (startedOffline.current) {
        startedOffline.current = false;
        if (navigator.onLine) { window.location.reload(); return; }
      }
      setBlocked(false);
      setStillOffline(false);
    });
    return () => { stop(); if (timer) clearTimeout(timer); };
  }, []);

  useEffect(() => { if (blocked) screenRef.current?.focus(); }, [blocked]);

  const retry = () => {
    if (!navigator.onLine) { setStillOffline(true); return; }
    if (startedOffline.current) { window.location.reload(); return; }
    setBlocked(false);
    setStillOffline(false);
  };

  return (
    <>
      {!startedOffline.current && <div className="contents" {...inertWhen(blocked)}>{children}</div>}
      {blocked && (
        <main ref={screenRef} tabIndex={-1} role="alertdialog" aria-modal="true" aria-labelledby="offline-title" className="fixed left-0 top-0 z-[9000] h-full w-full outline-none flex items-center justify-center overflow-y-auto bg-gray-50 px-6" dir="rtl">
          <section className="w-full max-w-sm rounded-[28px] border border-gray-100 bg-white px-6 py-8 text-center shadow-[0_18px_55px_rgba(15,23,42,0.08)]">
            <span className="mx-auto flex h-16 w-16 items-center justify-center rounded-2xl bg-emerald-50 text-[#005931]">
              <WifiOff size={30} />
            </span>
            <h1 id="offline-title" className="mt-5 text-xl font-black text-gray-950">مفيش اتصال بالإنترنت</h1>
            <p className="mt-2 text-sm leading-6 text-gray-500">اتأكد من الواي فاي أو بيانات الموبايل وحاول تاني.</p>
            {startedOffline.current
              ? hasCache && <p className="mt-3 text-xs leading-5 text-gray-400">بيانات المتجر المحفوظة موجودة وهتتحدّث أول ما الاتصال يرجع.</p>
              : <p className="mt-3 text-xs leading-5 text-gray-400">أول ما النت يرجع هتكمّل من نفس المكان، ومش هتخسر حاجة.</p>}
            <button
              type="button"
              onClick={retry}
              className="mt-6 flex min-h-12 w-full items-center justify-center gap-2 rounded-xl bg-[#005931] px-4 text-sm font-bold text-white active:scale-[0.99]"
            >
              <RefreshCw size={17} />
              إعادة المحاولة
            </button>
            {stillOffline && <p role="status" className="mt-3 text-xs font-bold text-amber-700">لسه مفيش نت. أول ما يرجع هنفتح لوحدنا.</p>}
          </section>
        </main>
      )}
    </>
  );
};

export default AddressGuard;
