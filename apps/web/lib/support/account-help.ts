const accountRoots = new Set([
  'account',
  'agency-work',
  'appointments',
  'contractor',
  'dashboard',
  'disputes',
  'documents',
  'financials',
  'homeowner',
  'jobs',
  'landlord',
  'maintenance',
  'messages',
  'notifications',
  'payments',
  'portfolio',
  'properties',
  'scheduling',
  'settings',
  'tenant',
]);

export function accountHelpReturnPath(path: string | undefined): string | null {
  if (!path || !/^\/[a-z0-9/-]+$/i.test(path) || path.includes('//'))
    return null;
  if (!accountRoots.has(path.split('/')[1]) || path.startsWith('/account/help'))
    return null;
  return path;
}

export function accountHelpHref(path: string): string {
  const returnPath = accountHelpReturnPath(path);
  return returnPath
    ? '/account/help?from=' + encodeURIComponent(returnPath)
    : '/account/help';
}
