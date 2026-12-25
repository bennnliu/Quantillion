const SITE = 'quantillion.snipertechnologies.com';

/** Public by design: it names the site in Cloudflare Web Analytics and is sent by every visitor's browser. */
const SITE_ID = '60ae0194283f42e2852959dd6e00e03b';

/**
 * Counts visits with Cloudflare Web Analytics, which sets no cookie. Only on the live site: development, tests, the
 * single file and copies hosted elsewhere load nothing. `spa: false` counts one page view per load, whatever the
 * game does with the browser history.
 */
export function countVisit(host = location.hostname): void {
  if (host !== SITE) return;
  const script = document.createElement('script');
  script.src = 'https://static.cloudflareinsights.com/beacon.min.js';
  script.dataset.cfBeacon = JSON.stringify({ token: SITE_ID, spa: false });
  document.head.append(script);
}
