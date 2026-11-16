import type { NextConfig } from "next";

const isDevelopment = process.env.NODE_ENV === "development";
const contentSecurityPolicy = [
  "default-src 'self'",
  `script-src 'self' 'unsafe-inline'${isDevelopment ? " 'unsafe-eval'" : ""}`,
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob: http: https:",
  "font-src 'self' data:",
  "connect-src 'self' http: https:",
  "media-src 'self' blob: http: https:",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'",
].join("; ");

const nextConfig: NextConfig = {
  output: "standalone",
  // The CLI checker currently loses captured stdout under this Node 24 environment.
  // Use the TypeScript compiler API; `npm run typecheck` remains the explicit gate.
  experimental: { useTypeScriptCli: false },
  async headers() {
    return [
      {
        source: "/:path*",
        headers: [
          { key: "Content-Security-Policy", value: contentSecurityPolicy },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "X-Frame-Options", value: "DENY" },
          { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=(), payment=()" },
        ],
      },
    ];
  },
  async rewrites() {
    const internalAPI = (process.env.INTERNAL_API_URL || "http://localhost:8080/api/v1").replace(/\/$/, "");
    const internalOrigin = internalAPI.replace(/\/api\/v1$/, "");
    return [
      { source: "/api/v1/:path*", destination: `${internalAPI}/:path*` },
      { source: "/media/:path*", destination: `${internalOrigin}/media/:path*` },
      { source: "/فروشگاه", destination: "/shop" },
      { source: "/حساب", destination: "/account" },
      { source: "/محصول/:slug", destination: "/product/:slug" },
      { source: "/دسته/:slug", destination: "/category/:slug" },
    ];
  },
  poweredByHeader: false,
};

export default nextConfig;

