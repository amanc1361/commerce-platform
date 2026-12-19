import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getCategories,getStore,getTemplate } from "@/lib/data";
import { PageRenderer } from "@/components/page-renderer";
import { Header } from "@/components/header";
import { Footer } from "@/components/footer";
import Link from "next/link";
import {categoryTrail,categoryTree} from "@commerce/storefront-contract/categories";
async function category(slug:string){const item=(await getCategories()).find(c=>c.slug===slug);if(!item)notFound();return item}
export async function generateMetadata({params}:{params:Promise<{slug:string}>}):Promise<Metadata>{const {slug}=await params;const [c,t]=await Promise.all([category(slug),getTemplate("category",slug)]);return{title:c.seo?.title||t.document.seo.title||c.name,description:c.seo?.description||t.document.seo.description||c.description,alternates:{canonical:c.seo?.canonicalUrl||`/category/${encodeURIComponent(slug)}`},robots:c.seo?.robots||{index:!t.document.seo.noindex,follow:true},openGraph:{images:c.seo?.ogImage?[c.seo.ogImage]:[]}}}
export default async function CategoryPage({params}:{params:Promise<{slug:string}>}){
 const {slug}=await params;
 const [c,store,template,categories]=await Promise.all([category(slug),getStore(),getTemplate("category",slug),getCategories()]);
 const trail=categoryTrail(categories,c.id);
 // Walk the normalized hierarchy so parentSlug-only API responses work too.
 const find=(nodes:ReturnType<typeof categoryTree>):ReturnType<typeof categoryTree>[number]|undefined=>{
  for(const node of nodes){if(node.category.id===c.id)return node;const child=find(node.children);if(child)return child;}
 };
 const children=find(categoryTree(categories))?.children??[];
 return <><Header themeId={template.document.theme} pathname={`/category/${encodeURIComponent(slug)}`}/><main id="main">
  <nav className="commerce-category-trail" aria-label="مسیر دسته‌بندی"><Link href="/shop">محصولات</Link>{trail.map(item=><span key={item.id}> / {item.id===c.id?<span aria-current="page">{item.name}</span>:<Link href={`/category/${encodeURIComponent(item.slug)}`}>{item.name}</Link>}</span>)}</nav>
  {!!children.length&&<nav className="commerce-category-children" aria-label="زیردسته‌های این دسته">{children.map(({category:item})=><Link key={item.id} href={`/category/${encodeURIComponent(item.slug)}`}>{item.name}</Link>)}</nav>}
  <PageRenderer template={template} context={{store,category:c}} categorySlug={slug}/>
 </main><Footer themeId={template.document.theme} pathname={`/category/${encodeURIComponent(slug)}`}/></>;
}
