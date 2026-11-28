import type { Metadata } from "next";
import { getStore,getTemplate } from "@/lib/data";
import { PageRenderer } from "@/components/page-renderer";
import { Header } from "@/components/header";
import { Footer } from "@/components/footer";
export async function generateMetadata({params}:{params:Promise<{slug:string}>}):Promise<Metadata>{const {slug}=await params;const t=await getTemplate("page",slug);return{title:t.document.seo.title||slug,description:t.document.seo.description,alternates:{canonical:`/pages/${encodeURIComponent(slug)}`},robots:{index:!t.document.seo.noindex,follow:true}}}
export default async function Page({params}:{params:Promise<{slug:string}>}){const {slug}=await params;const [template,store]=await Promise.all([getTemplate("page",slug),getStore()]);return <><Header themeId={template.document.theme}/><main id="main"><PageRenderer template={template} context={{store}}/></main><Footer themeId={template.document.theme}/></>}
