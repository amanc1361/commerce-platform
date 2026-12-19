import type { Metadata } from "next";
import { getStore,getTemplate } from "@/lib/data";
import { PageRenderer } from "@/components/page-renderer";
import { Header } from "@/components/header";
import { Footer } from "@/components/footer";

export async function generateMetadata():Promise<Metadata>{const [t,s]=await Promise.all([getTemplate("home"),getStore()]);return{title:{absolute:t.document.seo.title||s.seo_title||s.name||"فروشگاه"},description:t.document.seo.description||s.seo_description,alternates:{canonical:"/"},robots:{index:!t.document.seo.noindex,follow:true}}}
export default async function Home(){const [template,store]=await Promise.all([getTemplate("home"),getStore()]);return <><Header themeId={template.document.theme} pathname="/"/><main id="main"><PageRenderer template={template} context={{store}}/></main><Footer themeId={template.document.theme} pathname="/"/></>}
