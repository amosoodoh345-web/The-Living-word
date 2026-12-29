export function accountDestination(session) {
  return session ? 'home' : null;
}

export function confirmationDestination(session) {
  return session ? 'home' : 'signin';
}

export function authRedirectUrl(type, currentHref, publicSiteUrl = '') {
  const origin = publicSiteUrl.trim()
    ? new URL(publicSiteUrl).origin
    : new URL(currentHref).origin;
  const url = new URL('/', origin);
  url.searchParams.set('auth', type);
  return url.toString();
}
