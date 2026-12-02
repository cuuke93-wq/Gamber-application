import type { NextConfig } from 'next';

const API = process.env.API_URL ?? 'http://localhost:4000';
const isProd = process.env.NODE_ENV === 'production';

// Next.js injects inline bootstrap scripts, so 'unsafe-inline' is needed for scripts until nonce-based CSP is adopted;
// everything else is locked to this origin. 'unsafe-eval' is only allowed for the dev server's hot reload.
const CSP = [
  "default-src 'self'",
  `script-src 'self' 'unsafe-inline'${isProd ? '' : " 'unsafe-eval'"}`,
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:",
  "font-src 'self' data:",
  "connect-src 'self'",
  "media-src 'self' blob:",
  "worker-src 'self' blob:",
  'frame-src https://www.openstreetmap.org',
  "frame-ancestors 'none'",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
].join('; ');

const config: NextConfig = {
  reactStrictMode: true,
  poweredByHeader: false,
  async rewrites() {
    // The browser talks to the API through the same origin, so session cookies stay first-party.
    return [{ source: '/api/:path*', destination: `${API}/api/:path*` }];
  },
  async headers() {
    return [{
      source: '/:path*',
      headers: [
        { key: 'X-Frame-Options', value: 'DENY' },
        { key: 'X-Content-Type-Options', value: 'nosniff' },
        { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
        { key: 'Permissions-Policy', value: 'camera=(self), geolocation=(self), microphone=(), payment=()' },
        { key: 'Content-Security-Policy', value: CSP },
        { key: 'Cross-Origin-Opener-Policy', value: 'same-origin' },
        ...(isProd ? [{ key: 'Strict-Transport-Security', value: 'max-age=63072000; includeSubDomains; preload' }] : []),
      ],
    }];
  },
};
export default config;
