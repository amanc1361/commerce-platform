import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getCategories,getStore,getTemplate } from "@/lib/data";
import { PageRenderer } from "@/components/page-renderer";
import { Header } from "@/components/header";
import { Footer } from "@/components/footer";
async function category(slug:string){const item=(await getCategories()).find(c=>c.slug===slug);if(!item)notFound();return item}
export async function generateMetadata({params}:{params:Promise<{slug:string}>}):Promise<Metadata>{const {slug}=await params;const [c,t]=await Promise.all([category(slug),getTemplate("category",slug)]);return{title:c.seo?.title||t.document.seo.title||c.name,description:c.seo?.description||t.document.seo.description||c.description,alternates:{canonical:c.seo?.canonicalUrl||`/category/${encodeURIComponent(slug)}`},robots:c.seo?.robots||{index:!t.document.seo.noindex,follow:true},openGraph:{images:c.seo?.ogImage?[c.seo.ogImage]:[]}}}
export default async function CategoryPage({params}:{params:Promise<{slug:string}>}){const {slug}=await params;const [c,store,template]=await Promise.all([category(slug),getStore(),getTemplate("category",slug)]);return <><Header themeId={template.document.theme}/><main id="main"><PageRenderer template={template} context={{store,category:c}} categorySlug={slug}/></main><Footer themeId={template.document.theme}/></>}
