/** The two cloudflareinsights.com addresses are the visit counter's (apps/web/src/analytics.ts). */
export const CONTENT_SECURITY_POLICY = [
  "default-src 'self'",
  "script-src 'self' https://static.cloudflareinsights.com/beacon.min.js",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:",
  "font-src 'self'",
  "connect-src 'self' https://cloudflareinsights.com/cdn-cgi/rum",
  "frame-ancestors 'none'",
  "base-uri 'none'",
  "form-action 'self'",
].join('; ');

export const HSTS_SECONDS = 365 * 24 * 60 * 60;

/**
 * CloudFront Function (viewer response) that sets the same headers as the response headers policy.
 * Used on the Free flat-rate plan, where custom response headers policies are not available.
 */
export function headersFunctionCode(): string {
  const headers = {
    'content-security-policy': CONTENT_SECURITY_POLICY,
    'strict-transport-security': `max-age=${HSTS_SECONDS}`,
    'x-content-type-options': 'nosniff',
    'x-frame-options': 'DENY',
    'referrer-policy': 'same-origin',
  };
  return `var HEADERS = ${JSON.stringify(headers)};
function handler(event) {
  var response = event.response;
  Object.keys(HEADERS).forEach(function (name) {
    response.headers[name] = { value: HEADERS[name] };
  });
  return response;
}
`;
}
