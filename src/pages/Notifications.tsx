import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { BellRing, CheckCheck, SlidersHorizontal } from 'lucide-react';
import { Link, useNavigate } from 'react-router-dom';
import { useInfiniteQuery, useQueryClient, type InfiniteData } from '@tanstack/react-query';
import MainLayout from '@/components/layout/MainLayout';
import TopNavBar from '@/components/layout/TopNavBar';
import PushPermissionCard from '@/components/notifications/PushPermissionCard';
import BrandLoader from '@/components/ui/BrandLoader';
import { Button } from '@/components/ui/button';
import { useUser } from '@/contexts/UserContext';
import { useToast } from '@/hooks/use-toast';
import {
  fetchNotificationPage,
  markAllCustomerNotificationsReadV2,
  markNotificationOpened,
  recordNotificationsSeen,
  type CustomerNotificationItemV2,
  type InboxCursor,
  type NotificationPage,
} from '@/services/notificationCenterV2';
import { notificationMeta, notificationTarget, relativeTime } from '@/lib/notificationMeta';
import { INBOX_CHIPS, chipMatches, groupByDay, type InboxChip } from '@/features/notifications/categories';
import { notificationKeys } from '@/features/notifications/queryKeys';
import { chipCategory, createSeenBatcher } from '@/features/notifications/contract';
import { useUnreadCount } from '@/features/notifications/useNotificationData';
import './notifications.css';

type Pages = InfiniteData<NotificationPage, InboxCursor | null>;

/** One batcher per app session: each id is sent to `record_notifications_seen_v1` once. */
const seenBatcher = createSeenBatcher({ send: recordNotificationsSeen, delayMs: 1500 });

const markItemsRead = (data: Pages | undefined, predicate: (item: CustomerNotificationItemV2) => boolean): Pages | undefined => {
  if (!data) return data;
  const readAt = new Date().toISOString();
  return {
    ...data,
    pages: data.pages.map(page => ({
      ...page,
      items: page.items.map(item => (predicate(item) && !item.read_at ? { ...item, read_at: readAt } : item)),
    })),
  };
};

/** Customer inbox (approved design AppInbox): chips الكل / طلباتي / العروض, day groups, «اعرض الأقدم». */
const Notifications = () => {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { user, session, authLoading } = useUser();
  const { toast } = useToast();
  const [chip, setChip] = useState<InboxChip>('all');
  const [markingAll, setMarkingAll] = useState(false);
  const unread = useUnreadCount();

  // «العروض» asks the server for `marketing` only; «الكل» and «طلباتي» read everything (طلباتي filters on the device).
  const category = chipCategory(chip);
  const inbox = useInfiniteQuery({
    queryKey: notificationKeys.inboxFor(user?.id, category),
    enabled: !!user?.id && !!session && !authLoading,
    initialPageParam: null as InboxCursor | null,
    queryFn: ({ pageParam }) => fetchNotificationPage({ cursor: pageParam, category }),
    getNextPageParam: lastPage => lastPage.nextCursor,
    staleTime: 15_000,
    refetchOnWindowFocus: true,
    retry: 1,
  });

  const allItems = useMemo(() => {
    const seen = new Set<string>();
    return (inbox.data?.pages || []).flatMap(page => page.items).filter(item => {
      if (seen.has(item.id)) return false;
      seen.add(item.id);
      return true;
    });
  }, [inbox.data]);
  const items = allItems.filter(item => chipMatches(chip, item.category));
  const groups = groupByDay(items);
  const unreadCount = unread.data ?? inbox.data?.pages[0]?.unread ?? allItems.filter(item => !item.read_at).length;

  // «seen» = the card was at least half on screen. Batched (debounced) into record_notifications_seen_v1.
  const observerRef = useRef<IntersectionObserver | null>(null);
  useEffect(() => {
    if (typeof IntersectionObserver === 'undefined') return undefined;
    const observer = new IntersectionObserver(entries => {
      for (const entry of entries) {
        if (!entry.isIntersecting) continue;
        const id = (entry.target as HTMLElement).dataset.notificationId;
        seenBatcher.add(id);
        observer.unobserve(entry.target);
      }
    }, { threshold: 0.5 });
    observerRef.current = observer;
    return () => {
      observer.disconnect();
      observerRef.current = null;
      seenBatcher.flush();
    };
  }, []);
  const watchSeen = useCallback((item: CustomerNotificationItemV2) => (node: HTMLElement | null) => {
    if (node && !item.seen_at) observerRef.current?.observe(node);
  }, []);

  const refreshCounts = () => {
    void queryClient.invalidateQueries({ queryKey: notificationKeys.unread(user?.id) });
  };

  const markAllRead = async () => {
    if (!user?.id || unreadCount === 0 || markingAll) return;
    setMarkingAll(true);
    try {
      await markAllCustomerNotificationsReadV2();
      queryClient.setQueriesData<Pages>({ queryKey: notificationKeys.inbox(user.id) }, current => markItemsRead(current, () => true));
      queryClient.setQueryData<number>(notificationKeys.unread(user.id), 0);
      refreshCounts();
    } catch {
      toast({ title: 'معرفناش نحدّث الإشعارات', description: 'جرّب تاني.', variant: 'destructive' });
    } finally {
      setMarkingAll(false);
    }
  };

  const openNotification = (item: CustomerNotificationItemV2) => {
    if (user?.id && !item.read_at) {
      queryClient.setQueriesData<Pages>({ queryKey: notificationKeys.inbox(user.id) }, current => markItemsRead(current, entry => entry.id === item.id));
      queryClient.setQueryData<number>(notificationKeys.unread(user.id), count => Math.max(0, (count ?? 1) - 1));
    }
    // Opening the target matters more than the read receipt; the receipt is sent in the background.
    void markNotificationOpened(item.id, 'inbox').finally(refreshCounts);
    const target = notificationTarget(item);
    if (target) navigate(target);
  };

  const settingsLink = (
    <Link to="/account/notifications" className="hdr-btn" aria-label="إعدادات الإشعارات">
      <SlidersHorizontal size={20} />
    </Link>
  );

  return (
    <MainLayout>
      <TopNavBar variant="title" hideLogo hideSearch pageTitle="الإشعارات" showBackButton endAction={settingsLink} />
      <div className="mx-auto max-w-4xl px-4 py-4 sm:px-6">
        {authLoading ? (
          <div className="flex min-h-64 items-center justify-center"><BrandLoader label="جاري تحميل الإشعارات" /></div>
        ) : !session || !user ? null : (
          <div className="space-y-4">
            <div className="nt-header">
              <div className="nt-chips hide-scrollbar" role="tablist" aria-label="نوع الإشعارات">
                {INBOX_CHIPS.map(entry => (
                  <button
                    key={entry.key}
                    type="button"
                    role="tab"
                    aria-selected={chip === entry.key}
                    onClick={() => setChip(entry.key)}
                    className={`nt-chip ${chip === entry.key ? 'is-active' : ''}`}
                  >
                    {entry.label}
                  </button>
                ))}
              </div>
            </div>

            <PushPermissionCard />

            {inbox.isLoading ? (
              <div className="nt-list" role="status" aria-label="جاري تحميل الإشعارات">
                {[0, 1, 2, 3].map(index => <div key={index} className="nt-skeleton" />)}
              </div>
            ) : inbox.isError ? (
              <section role="alert" className="nt-empty">
                <h2>معرفناش نحمّل الإشعارات</h2>
                <p>راجع النت وجرّب تاني.</p>
                <Button className="mt-5 rounded-xl" onClick={() => void inbox.refetch()}>جرّب تاني</Button>
              </section>
            ) : (
              <div>
                {items.length === 0 ? (
                  <section className="nt-empty">
                    <span className="nt-empty__icon"><BellRing size={32} /></span>
                    <h2>{chip === 'offers' ? 'مفيش عروض هنا لسه' : 'مفيش إشعارات هنا لسه'}</h2>
                    <p>أول ما طلبك يتحرك أو يبقى في عرض جديد، هتلاقيه هنا على طول.</p>
                  </section>
                ) : groups.map((group, index) => (
                  <section key={group.label} aria-label={group.label}>
                    <div className="nt-group-row">
                      <h2 className="nt-group">{group.label}</h2>
                      {index === 0 && unreadCount > 0 && (
                        <button type="button" className="nt-mark-all" onClick={() => void markAllRead()} disabled={markingAll}>
                          {markingAll ? <BrandLoader size="sm" /> : <CheckCheck size={15} aria-hidden="true" />}
                          علّم الكل مقروء
                        </button>
                      )}
                    </div>
                    <div className="nt-list">
                      {group.items.map(item => {
                        const meta = notificationMeta(item.category, item.severity);
                        const Icon = meta.icon;
                        const tone = item.read_at ? 'grey' : meta.tone;
                        return (
                          <button
                            key={item.id}
                            ref={watchSeen(item)}
                            data-notification-id={item.id}
                            type="button"
                            onClick={() => openNotification(item)}
                            className={`nt-card ${item.read_at ? 'is-read' : 'is-unread'}`}
                          >
                            <span className={`nt-icon nt-icon--${tone}`} aria-hidden="true"><Icon size={22} /></span>
                            <span className="nt-body">
                              <span className="nt-title">{item.title}</span>
                              {item.body && <span className="nt-text">{item.body}</span>}
                              <span className="nt-time">{relativeTime(item.created_at)}</span>
                            </span>
                            {!item.read_at && <span className="nt-dot" aria-label="جديد" />}
                          </button>
                        );
                      })}
                    </div>
                  </section>
                ))}

                {inbox.hasNextPage && (
                  <button type="button" className="nt-more" onClick={() => void inbox.fetchNextPage()} disabled={inbox.isFetchingNextPage}>
                    {inbox.isFetchingNextPage && <BrandLoader size="sm" />}
                    اعرض الأقدم
                  </button>
                )}
              </div>
            )}
          </div>
        )}
      </div>
    </MainLayout>
  );
};

export default Notifications;
