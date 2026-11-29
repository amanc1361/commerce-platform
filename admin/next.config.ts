import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  output: "standalone",
  // Both Next.js apps share an origin; reserve a separate namespace for admin assets.
  assetPrefix: "/admin-assets",
  images: { path: "/admin-assets/_next/image" },
  async rewrites() {
    return [
      { source: "/admin-assets/fonts/:path*", destination: "/fonts/:path*" },
      { source: "/admin-assets/_next/:path*", destination: "/_next/:path*" },
    ];
  },
  outputFileTracingRoot: process.cwd(),
  // The CLI checker currently loses captured stdout under this Node 24 environment.
  // Use the TypeScript compiler API; `npm run typecheck` remains the explicit gate.
  experimental: { useTypeScriptCli: false },
  async headers() {
    return [
      {
        source: "/:path*",
        headers: [
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "X-Frame-Options", value: "DENY" },
          { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=(), payment=()" },
        ],
      },
    ];
  },
  poweredByHeader: false,
};

export default nextConfig;

