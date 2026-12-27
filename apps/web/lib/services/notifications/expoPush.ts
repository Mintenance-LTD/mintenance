// Keep both Expo token prefixes and the legacy UUID form accepted by
// expo-server-sdk-node. A malformed native token can reject an entire batch.
export function isExpoPushToken(token: unknown): token is string {
  return (
    typeof token === 'string' &&
    token.length <= 500 &&
    (/^(?:Expo|Exponent)PushToken\[[^\s[\]]+\]$/.test(token) ||
      /^[a-z\d]{8}-(?:[a-z\d]{4}-){3}[a-z\d]{12}$/i.test(token))
  );
}

/** Both endpoints require the same bearer credential when Expo push security is enabled. */
export function expoPushHeaders(): Record<string, string> {
  const token = process.env.EXPO_PUSH_ACCESS_TOKEN?.trim();
  return {
    Accept: 'application/json',
    'Content-Type': 'application/json',
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
  };
}

/** These are the Android channel IDs installed by NotificationPushSender. */
export function androidChannel(type: unknown): string {
  if (typeof type !== 'string') return 'default';
  if (/^(message|new_message)(_|$)/.test(type)) return 'messages';
  if (/^(bid|quote_amendment)_/.test(type)) return 'bid-notifications';
  if (
    /^(payment|refund|escrow|invoice_payment|job_tip_received|tip_received)(_|$)/.test(
      type
    )
  )
    return 'payments';
  if (/^(appointment|meeting)_/.test(type)) return 'meeting-reminders';
  if (
    /^(job|contract|location_sharing)_/.test(type) ||
    type === 'contractor_en_route' ||
    type === 'contractor_eta' ||
    type === 'contractor_arrived'
  )
    return 'job-updates';
  return 'default';
}
