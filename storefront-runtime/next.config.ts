import type { NextConfig } from "next";
import path from "node:path";
const config:NextConfig={output:"standalone",poweredByHeader:false,outputFileTracingRoot:path.resolve(process.cwd(),".."),transpilePackages:["@commerce/next-storefront","@commerce/storefront-contract","@commerce/theme-reference","@commerce/theme-classic"],experimental:{useTypeScriptCli:false},
 async headers(){return[{source:"/:path*",headers:[{key:"X-Content-Type-Options",value:"nosniff"},{key:"Referrer-Policy",value:"strict-origin-when-cross-origin"}]},{source:"/preview/:path*",headers:[{key:"Cache-Control",value:"private, no-store"},{key:"X-Robots-Tag",value:"noindex, nofollow"},{key:"Referrer-Policy",value:"no-referrer"},]}]}
};export default config;
