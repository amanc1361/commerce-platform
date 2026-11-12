import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  output: "standalone",
  async rewrites() {
    return [
      { source: "/فروشگاه", destination: "/shop" },
      { source: "/حساب", destination: "/account" },
      { source: "/محصول/:slug", destination: "/product/:slug" },
      { source: "/دسته/:slug", destination: "/category/:slug" },
    ];
  },
  poweredByHeader: false,
};

export default nextConfig;

