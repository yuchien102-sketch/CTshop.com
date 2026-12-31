/** @type {import('next').NextConfig} */
const securityHeaders = [
  { key: 'X-Content-Type-Options', value: 'nosniff' },
  { key: 'X-Frame-Options', value: 'DENY' },
  { key: 'Referrer-Policy', value: 'no-referrer' },
  { key: 'Permissions-Policy', value: 'camera=(), microphone=(), geolocation=(), payment=(), usb=()' },
  { key: 'Cross-Origin-Opener-Policy', value: 'same-origin' },
  { key: 'Cross-Origin-Resource-Policy', value: 'same-origin' },
  { key: 'X-Permitted-Cross-Domain-Policies', value: 'none' }
];
if (process.env.NODE_ENV === 'production') {
  securityHeaders.push({ key: 'Strict-Transport-Security', value: 'max-age=31536000; includeSubDomains' });
}
const nextConfig = {
  poweredByHeader: false,
  transpilePackages: ['@delta/shared'],
  async rewrites() {
    return process.env.API_PROXY === '1' ? [{ source: '/api/:path*', destination: 'http://127.0.0.1:4000/api/:path*' }] : [];
  },
  async headers() {
    return [{ source: '/:path*', headers: securityHeaders }];
  }
};
module.exports = nextConfig;
