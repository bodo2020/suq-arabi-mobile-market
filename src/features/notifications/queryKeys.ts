/** React Query keys for the customer notification feature (never persisted on the device). */
export const notificationKeys = {
  inbox: (userId: string | undefined) => ['customer-notification-inbox', userId] as const,
  unread: (userId: string | undefined) => ['customer-notification-unread', userId] as const,
  preferences: (userId: string | undefined) => ['customer-notification-preferences', userId] as const,
  topics: (userId: string | undefined) => ['customer-notification-topics', userId] as const,
  deliveredOrder: (userId: string | undefined) => ['customer-has-delivered-order', userId] as const,
};
