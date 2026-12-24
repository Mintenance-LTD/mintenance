import { serverSupabase } from '@/lib/api/supabaseServer';

/** Funds and formal work updates use their own delivery paths. Only direct
 * messages and calls are subject to a two-way contact block. */
export async function directContactAllowed(
  type: string,
  metadata: Record<string, unknown> | null | undefined,
  recipient: string
) {
  if (
    ![
      'message',
      'new_message',
      'message_received',
      'video_call',
      'video_call_invitation',
    ].includes(type)
  )
    return true;
  const sender =
    metadata?.senderId ?? metadata?.sender_id ?? metadata?.fromUserId;
  if (typeof sender !== 'string' || !sender) return false;
  try {
    const { data, error } = await serverSupabase.rpc('contact_blocked', {
      p_actor: recipient,
      p_peer: sender,
    });
    return !error && data === false;
  } catch {
    return false;
  }
}
