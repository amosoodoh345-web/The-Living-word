export function pageFromLocation(location, routablePages) {
  const pathname = String(location?.pathname || '/').replace(/\/+$/, '') || '/';
  if (pathname === '/admin') return 'admin';

  const search = new URLSearchParams(location?.search || '');
  const callback = search.get('auth');
  if (callback === 'recovery') return 'reset';
  if (callback === 'confirmed') return 'signin';

  const hashPage = String(location?.hash || '')
    .slice(1)
    .replace(/^\/+/, '')
    .trim();

  if (routablePages.includes(hashPage)) return hashPage;
  return search.get('view') === 'testimonies' ? 'testimonies' : 'welcome';
}
