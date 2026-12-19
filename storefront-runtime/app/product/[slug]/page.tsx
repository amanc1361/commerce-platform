import {ProductBundles} from "@/components/product-bundles";
import type { Metadata } from "next";
import { getProduct,getStore,getTemplate } from "@/lib/data";
import { PageRenderer } from "@/components/page-renderer";
import { Header } from "@/components/header";
import { Footer } from "@/components/footer";

export async function generateMetadata({params}:{params:Promise<{slug:string}>}):Promise<Metadata>{const {slug}=await params;const [p,t]=await Promise.all([getProduct(slug),getTemplate("product",slug)]);return{title:p.seo?.title||t.document.seo.title||p.name,description:p.seo?.description||t.document.seo.description||p.shortDescription,alternates:{canonical:p.seo?.canonicalUrl||`/product/${encodeURIComponent(slug)}`},robots:p.seo?.robots||{index:!t.document.seo.noindex,follow:true},openGraph:{images:p.seo?.ogImage||p.image?[p.seo?.ogImage||p.image!]:[]}}}
export default async function ProductPage({params}:{params:Promise<{slug:string}>}){const {slug}=await params;const [product,store,template]=await Promise.all([getProduct(slug),getStore(),getTemplate("product",slug)]);return <><Header themeId={template.document.theme} pathname={`/product/${encodeURIComponent(slug)}`}/><main id="main"><nav className="sf-breadcrumb"><a href="/">خانه</a> / <a href="/shop">محصولات</a> / {product.name}</nav><PageRenderer template={template} context={{store,product}} product={product}/><ProductBundles productID={product.id}/></main><Footer themeId={template.document.theme} pathname={`/product/${encodeURIComponent(slug)}`}/></>}
