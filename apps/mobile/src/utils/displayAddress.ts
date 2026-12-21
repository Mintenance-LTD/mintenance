/** Collapse repeated comma-separated address components for display only. */
export function displayAddress(value: string): string {
  const seen = new Set<string>();
  return value
    .split(',')
    .map((part) => part.trim())
    .filter((part) => {
      const key = part
        .toLocaleLowerCase('en-GB')
        .replace(/\s+/g, ' ')
        .replace(/^([a-z]{1,2}\d[a-z\d]?)\s*(\d[a-z]{2})$/, '$1$2');
      if (!key || seen.has(key)) return false;
      seen.add(key);
      return true;
    })
    .join(', ');
}
