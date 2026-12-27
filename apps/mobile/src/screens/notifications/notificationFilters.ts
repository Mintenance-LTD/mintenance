/**
 * Notification filtering and text utility functions.
 */

import { NotificationData } from '../../services/NotificationService';
import { FilterTab } from './notificationConfig';

export function formatRelativeTime(timestamp: string): string {
  const date = new Date(timestamp);
  const now = new Date();
  const diff = now.getTime() - date.getTime();
  const minutes = Math.floor(diff / 60000);
  const hours = Math.floor(minutes / 60);
  const days = Math.floor(hours / 24);
  if (days > 0) return `${days}d ago`;
  if (hours > 0) return `${hours}h ago`;
  if (minutes > 0) return `${minutes}m ago`;
  return 'just now';
}

export function stripEmoji(text: string): string {
  return text
    .replace(
      /[\u{1F600}-\u{1F9FF}]|[\u{2600}-\u{26FF}]|[\u{2700}-\u{27BF}]|[\u{FE00}-\u{FE0F}]|[\u{1F000}-\u{1FFFF}]|[\u200D]|[\u{E0020}-\u{E007F}]/gu,
      ''
    )
    .trim();
}

export const filterNotifications = (
  notifications: NotificationData[],
  tab: FilterTab
): NotificationData[] => {
  switch (tab) {
    case 'unread':
      return notifications.filter((n) => !n.read);
    case 'jobs':
      return notifications.filter((n) =>
        [
          'job_update',
          'job_started',
          'job_assigned',
          'job_confirmed',
          'job_terminated',
          'job_nearby',
          'job_invitation_from_repeat_client',
          'changes_requested',
          'completion_confirmed',
          'location_sharing_request',
          'contractor_en_route',
          'contractor_eta',
          'contractor_arrived',
          'job_cancelled',
          'job_auto_cancelled',
          'bid_received',
          'bid_rejected',
          'quote_sent',
          'quote_amendment_update',
          'new_job',
          'job_posted',
          'job_completed',
          'bid_accepted',
          'contract_created',
          'contract_accepted',
          'contract_pending_signature',
          'contract_signed',
        ].includes(n.type)
      );
    case 'payments':
      return notifications.filter((n) =>
        /^(payment|refund|escrow|invoice_payment|job_tip_received|tip_received)(_|$)/.test(
          n.type
        )
      );
    case 'messages':
      return notifications.filter((n) =>
        [
          'message',
          'message_received',
          'meeting_scheduled',
          'new_message',
        ].includes(n.type)
      );
    default:
      return notifications;
  }
};
