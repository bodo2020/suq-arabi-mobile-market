import React from 'react';
import { Bell } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { useUser } from '@/contexts/UserContext';
import { useUnreadCount } from '@/features/notifications/useNotificationData';

/** Header bell. The count comes from `useUnreadCount` (realtime-driven via NotificationHub). */
const CustomerNotificationBell: React.FC = () => {
  const navigate = useNavigate();
  const { user } = useUser();
  const unread = useUnreadCount();

  if (!user) return null;

  const count = unread.data || 0;

  return (
    <button
      type="button"
      onClick={() => navigate('/notifications')}
      title="الإشعارات"
      aria-label={count ? `الإشعارات، ${count} غير مقروء` : 'الإشعارات'}
      className="hdr-btn"
    >
      <Bell size={20} />
      {count > 0 && (
        <span className="hdr-badge">
          {count > 99 ? '99+' : count}
        </span>
      )}
    </button>
  );
};

export default React.memo(CustomerNotificationBell);
