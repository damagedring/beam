const commonHeaders = Object.freeze({
  'Referrer-Policy': 'no-referrer',
  'X-Content-Type-Options': 'nosniff',
});
const documentHeaders = Object.freeze({
  ...commonHeaders,
  'Content-Security-Policy': "frame-ancestors 'none'",
  'X-Frame-Options': 'DENY',
  'Permissions-Policy': 'camera=(self), microphone=(), geolocation=(), display-capture=(), payment=(), usb=()',
});

export const beamResponseHeaders = contentType =>
  contentType.startsWith('text/html') ? documentHeaders : commonHeaders;
