const directives = [
  "default-src 'none'", "script-src 'self'", "script-src-attr 'none'", "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data:", "manifest-src 'self'", "font-src 'self'", "connect-src 'none'", "object-src 'none'",
  "frame-src 'none'", "worker-src 'none'", "form-action 'none'", "base-uri 'none'",
];

export function beamContentPolicy(sameOriginAPI = false) {
  return directives.map(directive => sameOriginAPI && directive === "connect-src 'none'"
    ? "connect-src 'self'" : directive).join('; ');
}

export function applyBeamContentPolicy(markup, sameOriginAPI) {
  const fallback = '<meta http-equiv="Content-Security-Policy" content="' + beamContentPolicy() + '">';
  const position = markup.indexOf(fallback);
  const firstResource = markup.search(/<(?:link|script)\b/i);
  if (position < 0 || position >= firstResource || markup.lastIndexOf(fallback) !== position ||
      !markup.includes('<meta name="referrer" content="no-referrer">')) {
    throw Error('Beam entry must declare its default content and referrer policies before loading assets');
  }
  return markup.replace(fallback, '<meta http-equiv="Content-Security-Policy" content="' +
    beamContentPolicy(sameOriginAPI) + '">');
}
