import React from 'react';
import { useLocation } from 'react-router-dom';
import { Home, RefreshCw } from 'lucide-react';
import { reportError } from '@/lib/errorReporting';

const RELOADED_KEY = 'sm-chunk-reload-at';

/** A page file that is gone after a new version was published (web), or was cut off by a weak connection. */
const isMissingPageFile = (error: unknown) =>
  /dynamically imported module|Importing a module script failed|error loading dynamically|Loading chunk|Unable to preload CSS/i
    .test(error instanceof Error ? `${error.name} ${error.message}` : String(error));

/** Reload for the new version, at most once a minute so a real fault cannot loop. */
function reloadOnce(): boolean {
  if (typeof navigator !== 'undefined' && !navigator.onLine) return false;
  try {
    if (Date.now() - Number(sessionStorage.getItem(RELOADED_KEY) || 0) < 60_000) return false;
    sessionStorage.setItem(RELOADED_KEY, String(Date.now()));
  } catch {
    return false;
  }
  window.location.reload();
  return true;
}

type Props = { children: React.ReactNode; resetKey?: string };
type State = { failed: boolean; reloading: boolean };

/**
 * Without this, one error while drawing any part of a page leaves the whole
 * app a blank white screen. It uses no context or data, so it also works when a
 * provider is what failed.
 */
export default class AppErrorBoundary extends React.Component<Props, State> {
  state: State = { failed: false, reloading: false };

  static getDerivedStateFromError(): Partial<State> {
    return { failed: true };
  }

  componentDidCatch(error: unknown, info: React.ErrorInfo) {
    if (isMissingPageFile(error) && reloadOnce()) { this.setState({ reloading: true }); return; }
    reportError(error, { componentStack: String(info.componentStack || '').slice(0, 2000) });
  }

  componentDidUpdate(previous: Props) {
    // The customer moved to another page: that one gets a clean try.
    if (this.state.failed && previous.resetKey !== this.props.resetKey) this.setState({ failed: false });
  }

  render() {
    if (!this.state.failed) return this.props.children;
    if (this.state.reloading) return <div className="min-h-screen bg-gray-50" />;
    return (
      <main role="alert" className="flex min-h-screen items-center justify-center bg-gray-50 px-6" dir="rtl">
        <section className="w-full max-w-sm rounded-[28px] border border-gray-100 bg-white px-6 py-8 text-center shadow-[0_18px_55px_rgba(15,23,42,0.08)]">
          <span className="mx-auto flex h-16 w-16 -rotate-6 items-center justify-center rounded-2xl bg-[#FFC120] text-3xl font-black text-[#005931]" aria-hidden="true">!</span>
          <h1 className="mt-5 text-xl font-black text-gray-950">حصلت مشكلة في الصفحة دي</h1>
          <p className="mt-2 text-sm leading-6 text-gray-500">شنطتك وحسابك زي ما هما. جرّب تفتحها تاني، ولو فضلت كده ارجع للرئيسية.</p>
          <button
            type="button"
            onClick={() => window.location.reload()}
            className="mt-6 flex min-h-12 w-full items-center justify-center gap-2 rounded-xl bg-[#005931] px-4 text-sm font-bold text-white active:scale-[0.99]"
          >
            <RefreshCw size={17} />
            افتحها تاني
          </button>
          <button
            type="button"
            onClick={() => window.location.assign('/')}
            className="mt-2.5 flex min-h-12 w-full items-center justify-center gap-2 rounded-xl bg-[#eaf7ef] px-4 text-sm font-bold text-[#005931] active:scale-[0.99]"
          >
            <Home size={17} />
            الرئيسية
          </button>
        </section>
      </main>
    );
  }
}

/** Around the pages: a page that fails is retried when the customer opens another one. */
export function PageErrorBoundary({ children }: { children: React.ReactNode }) {
  const { key, pathname } = useLocation();
  return <AppErrorBoundary resetKey={`${pathname}:${key}`}>{children}</AppErrorBoundary>;
}
