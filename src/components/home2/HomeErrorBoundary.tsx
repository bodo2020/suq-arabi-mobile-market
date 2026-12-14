import React from 'react';
import { track } from '@/lib/analytics';

/** If the new home page fails, show the current one instead of a blank screen. */
export default class HomeErrorBoundary extends React.Component<
  { fallback: React.ReactNode; children: React.ReactNode },
  { failed: boolean }
> {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  componentDidCatch(error: unknown) {
    console.error('[home v2] fell back to the current home', error);
    track('home_v2_error', { message: String((error as Error)?.message || error).slice(0, 200) });
  }

  render() {
    return this.state.failed ? this.props.fallback : this.props.children;
  }
}
