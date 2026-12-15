export interface JobAddress {
  location?: string | null;
  city?: string | null;
  postcode?: string | null;
}

// Prefer the dedicated columns. A historic combined address may also contain
// commas inside the street, so peel recognised components off the right.
export function splitJobAddress(job: JobAddress) {
  const parts = (job.location ?? '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  let postcode = job.postcode?.trim() ?? '';
  let city = job.city?.trim() ?? '';
  const last = parts.at(-1) ?? '';
  if (!postcode && /^[a-z]{1,2}\d[a-z\d]?\s?\d[a-z]{2}$/i.test(last))
    postcode = last;
  if (
    postcode &&
    last.replace(/\s/g, '').toUpperCase() ===
      postcode.replace(/\s/g, '').toUpperCase()
  ) {
    parts.pop();
    if (!city && parts.length > 1) city = parts.at(-1) ?? '';
  }
  if (city && parts.at(-1)?.toLowerCase() === city.toLowerCase()) parts.pop();
  return { address: parts.join(', '), city, postcode };
}
