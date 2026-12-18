import { serverSupabase } from '@/lib/api/supabaseServer';
import { InternalServerError } from '@/lib/errors/api-error';

export type Criteria = {
  maxPrice?: number;
  minRating?: number;
  requiredCertifications?: string[];
};
type Bid = { id: string; contractor_id: string; amount: number };
export function compareOffers(
  bids: Bid[],
  criteria: Criteria,
  ratings: Map<string, number[]>,
  registers: Map<string, Set<string>>
) {
  const evaluations = bids
    .map((bid) => {
      const reviews = ratings.get(bid.contractor_id) ?? [];
      const average = reviews.length
        ? reviews.reduce((a, b) => a + b, 0) / reviews.length
        : null;
      const reasons: string[] = [];
      if (!Number.isFinite(bid.amount) || bid.amount <= 0)
        reasons.push('Price unavailable');
      if (criteria.maxPrice != null && bid.amount > criteria.maxPrice)
        reasons.push('Over your price limit');
      if (
        criteria.minRating != null &&
        (average == null || average < criteria.minRating)
      )
        reasons.push('Minimum rating not confirmed');
      if (
        criteria.requiredCertifications?.some(
          (r) => !registers.get(bid.contractor_id)?.has(r.trim().toLowerCase())
        )
      )
        reasons.push('Check required credentials');
      return {
        ...bid,
        reviewCount: reviews.length,
        averageRating: average,
        meetsCriteria: !reasons.length,
        reasons,
      };
    })
    .sort(
      (a, b) =>
        Number(b.meetsCriteria) - Number(a.meetsCriteria) ||
        a.amount - b.amount ||
        (b.averageRating ?? 0) - (a.averageRating ?? 0) ||
        a.id.localeCompare(b.id)
    );
  const eligible = evaluations.filter((b) => b.meetsCriteria);
  return {
    evaluations,
    totalBids: bids.length,
    recommended: eligible[0] ?? null,
    explanation:
      'Lowest pending price meeting the selected filters. Check scope, credentials and feedback before accepting.',
  };
}

/** Caller must verify the job owner first. Never mutate a bid from an AI route. */
export async function readBids(jobId: string, criteria: Criteria = {}) {
  const { data, error } = await serverSupabase
    .from('bids')
    .select('id,contractor_id,amount')
    .eq('job_id', jobId)
    .eq('status', 'pending');
  if (error) throw new InternalServerError('Bids could not be loaded');
  const bids: Bid[] = (data ?? []).map((b) => ({
    ...b,
    amount: Number(b.amount),
  }));
  const ids = [...new Set(bids.map((b) => b.contractor_id))];
  const ratings = new Map<string, number[]>();
  const registers = new Map<string, Set<string>>();
  if (ids.length) {
    const reviews = await serverSupabase
      .from('reviews')
      .select('reviewee_id,rating')
      .in('reviewee_id', ids);
    if (reviews.error)
      throw new InternalServerError('Ratings could not be loaded');
    for (const r of reviews.data ?? [])
      if (typeof r.rating === 'number')
        ratings.set(r.reviewee_id, [
          ...(ratings.get(r.reviewee_id) ?? []),
          r.rating,
        ]);
    if (criteria.requiredCertifications?.length) {
      const credentials = await serverSupabase
        .from('credential_verifications')
        .select('user_id,register,expires_at')
        .in('user_id', ids)
        .eq('status', 'verified');
      if (credentials.error)
        throw new InternalServerError('Credentials could not be checked');
      for (const c of credentials.data ?? []) {
        if (c.expires_at && !(Date.parse(c.expires_at) > Date.now())) continue;
        const items = registers.get(c.user_id) ?? new Set<string>();
        if (c.register) items.add(c.register.trim().toLowerCase());
        registers.set(c.user_id, items);
      }
    }
  }
  return compareOffers(bids, criteria, ratings, registers);
}
