export function resolveApiPath(endpoint: string): string {
  const clean = endpoint.replace(/^\/+/, '');
  if (typeof window === 'undefined') return `/${clean}`;

  const pathname = window.location.pathname || '/';
  if (pathname === '/cite' || pathname.startsWith('/cite/')) {
    return `/cite/${clean}`;
  }

  const baseUrl = import.meta.env?.BASE_URL || '/';
  if (baseUrl && baseUrl !== '/' && baseUrl !== './') {
    return `${baseUrl.replace(/\/+$/, '')}/${clean}`;
  }

  return `/${clean}`;
}
