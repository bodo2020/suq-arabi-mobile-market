/** React Query keys for the customer notification feature (never persisted on the device). */
export const notificationKeys = {
  /** Prefix of every inbox query; `inboxFor` adds the chip's server category. */
  inbox: (userId: string | undefined) => ['customer-notification-inbox', userId] as const,
  inboxFor: (userId: string | undefined, category: string | null) => ['customer-notification-inbox', userId, category ?? 'all'] as const,
  unread: (userId: string | undefined) => ['customer-notification-unread', userId] as const,
  topics: (userId: string | undefined) => ['customer-notification-topics', userId] as const,
  deliveredOrder: (userId: string | undefined) => ['customer-has-delivered-order', userId] as const,
};
