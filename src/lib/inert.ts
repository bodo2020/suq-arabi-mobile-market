/**
 * React 18 drops a boolean `inert`, so the element stays reachable by keyboard
 * and screen reader. An empty string sets the real attribute.
 */
export const inertWhen = (on: boolean): { inert?: boolean } => (on ? { inert: '' as unknown as boolean } : {});
