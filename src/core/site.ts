import { getDomain, getHostname } from 'tldts';

/** The Site (registrable domain) of a URL or hostname, e.g. "www.lemonde.fr" → "lemonde.fr". */
export function siteOf(urlOrHost: string): string | null {
  const host = urlOrHost.includes('/') ? getHostname(urlOrHost) : urlOrHost;
  if (!host) return null;
  return getDomain(host, { allowPrivateDomains: true }) ?? host;
}
