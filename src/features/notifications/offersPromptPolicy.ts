/**
 * When to ask «تحب نبلّغك بالعروض؟» (approved design AppPrompt) and the Offers-page banner.
 * Owner rules: only after the customer's first delivered order, once; «مش دلوقتي» snoozes ~30 days;
 * never if they already opted in. Stored on the device only. Pure: used by the node test script.
 */
export const OFFERS_PROMPT_SNOOZE_MS = 30 * 24 * 60 * 60 * 1000;
export const OFFERS_PROMPT_MAX_ASKS = 3;

export type OffersPromptRecord = {
  /** accepted = said yes (never ask again); snoozed = «مش دلوقتي» */
  state: 'accepted' | 'snoozed';
  at: number;
  asks: number;
};

export function parseOffersPromptRecord(raw: string | null | undefined): OffersPromptRecord | null {
  if (!raw) return null;
  try {
    const value = JSON.parse(raw) as Partial<OffersPromptRecord>;
    if ((value.state !== 'accepted' && value.state !== 'snoozed') || !Number.isFinite(value.at)) return null;
    return { state: value.state, at: Number(value.at), asks: Math.max(1, Number(value.asks) || 1) };
  } catch {
    return null;
  }
}

export function isOffersAskSnoozed(record: OffersPromptRecord | null, now = Date.now()): boolean {
  if (!record) return false;
  if (record.state === 'accepted') return true;
  if (record.asks >= OFFERS_PROMPT_MAX_ASKS) return true;
  return now - record.at < OFFERS_PROMPT_SNOOZE_MS;
}

export function shouldShowOffersPrompt(input: {
  marketingEnabled: boolean | null | undefined;
  hasDeliveredOrder: boolean;
  record: OffersPromptRecord | null;
  now?: number;
}): boolean {
  if (input.marketingEnabled !== false) return false; // unknown or already opted in
  if (!input.hasDeliveredOrder) return false;
  return !isOffersAskSnoozed(input.record, input.now);
}

export function snoozeRecord(previous: OffersPromptRecord | null, now = Date.now()): OffersPromptRecord {
  return { state: 'snoozed', at: now, asks: (previous?.asks || 0) + 1 };
}

export function acceptedRecord(previous: OffersPromptRecord | null, now = Date.now()): OffersPromptRecord {
  return { state: 'accepted', at: now, asks: (previous?.asks || 0) + 1 };
}
