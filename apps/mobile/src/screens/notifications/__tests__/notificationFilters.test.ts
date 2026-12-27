import { filterNotifications } from '../notificationFilters';
import type { NotificationData } from '../../../services/NotificationService';
import { routeForNotification } from '../../../services/notifications/notificationRoutingTable';

const travel = ['contractor_en_route', 'contractor_eta', 'contractor_arrived'];
const payments = [
  'payment',
  'payment_received',
  'payment_released',
  'escrow_released',
];
const messages = ['message', 'message_received', 'new_message'];
const rows = [...travel, ...payments, ...messages].map((type) => ({
  type,
})) as NotificationData[];
it('includes arrival, refund and legacy events under the matching tabs', () => {
  expect(filterNotifications(rows, 'jobs').map((n) => n.type)).toEqual(travel);
  expect(filterNotifications(rows, 'payments').map((n) => n.type)).toEqual(
    payments
  );
  expect(filterNotifications(rows, 'messages').map((n) => n.type)).toEqual(
    messages
  );
});
it('opens the same job from an ETA as the original departure', () => {
  const data = { jobId: 'job' };
  expect(routeForNotification('contractor_eta', data)).toEqual(
    routeForNotification('contractor_en_route', data)
  );
});
