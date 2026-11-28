import type { MetadataRoute } from "next";
import { origin } from "@/lib/data";
export const dynamic="force-dynamic";
export default function robots():MetadataRoute.Robots{return{rules:{userAgent:"*",allow:"/",disallow:["/preview/","/account","/cart","/checkout","/payment-result","/pay-order/","/api/"]},sitemap:new URL("/sitemap.xml",origin()).href}}
