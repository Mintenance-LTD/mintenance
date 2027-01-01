// A navigation hint only. The callback never accepts a destination from it.
export const AGENCY_RETURN_COOKIE = '__Secure-mintenance-agency-return';
export const VERIFICATION_PATH = '/auth/callback';

export function rememberAgencyReturn(agency: boolean) {
  try {
    document.cookie = `${AGENCY_RETURN_COOKIE}=${agency ? '1' : ''}; Path=${VERIFICATION_PATH}; Max-Age=${agency ? 1800 : 0}; SameSite=Lax; Secure`;
  } catch {
    // Browsers can disable storage. The verification screen also has a
    // direct sign-in link, so a failed preference write must not block signup.
  }
}
