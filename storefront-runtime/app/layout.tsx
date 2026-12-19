import {safeURL} from "@commerce/storefront-contract";
import type { Metadata } from "next";
import { getStore, origin } from "@/lib/data";
import "./commerce.css";
import "./after-sales.css";
import "./reviews.css";
import "./wishlist.css";
import "@commerce/theme-reference/theme.css";
import "@commerce/theme-classic/theme.css";
import "@commerce/storefront-contract/price.css";
import "./catalog-navigation.css";

export async function generateMetadata():Promise<Metadata>{const store=await getStore();return{metadataBase:origin(),icons:safeURL(store.favicon_url||"")||undefined,title:{default:store.seo_title||store.name||"فروشگاه",template:`%s | ${store.name||"فروشگاه"}`},description:store.seo_description}}
export default function Layout({children}:{children:React.ReactNode}){return <html lang="fa-IR" dir="rtl"><body>{children}</body></html>}
