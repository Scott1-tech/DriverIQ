import type { NextConfig } from "next";

/** Browser security headers for every response. Script CSP is left to Next.js defaults (inline runtime). */
const securityHeaders = [
  { key: "Strict-Transport-Security", value: "max-age=63072000; includeSubDomains; preload" },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "X-Frame-Options", value: "DENY" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=(), payment=()" },
  { key: "Content-Security-Policy", value: "frame-ancestors 'none'; object-src 'none'; base-uri 'self'; form-action 'self'" },
];

const config: NextConfig = {
  reactStrictMode: true,
  poweredByHeader: false,
  // Documents and driver lists go up to 4 MB; the default is 1 MB. Vercel itself stops at 4.5 MB.
  experimental: { serverActions: { bodySizeLimit: "4.4mb" } },
  async headers() {
    return [{ source: "/:path*", headers: securityHeaders }];
  },
};
export default config;
