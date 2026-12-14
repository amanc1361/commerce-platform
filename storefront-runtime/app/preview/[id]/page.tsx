import { getPreview,getStore,getProduct,getProducts,getCategories } from "@/lib/data";
import { Header } from "@/components/header";
import { Footer } from "@/components/footer";
import { PageRenderer } from "@/components/page-renderer";
import { PreviewInspector } from "@/components/preview-inspector";
export const metadata={title:"پیش‌نمایش فروشگاه",robots:{index:false,follow:false},referrer:"no-referrer" as const};
export const dynamic="force-dynamic";
export default async function Preview({params,searchParams}:{params:Promise<{id:string}>;searchParams:Promise<{token?:string;resource?:string}>}){
 const [{id},query]=await Promise.all([params,searchParams]);
 const [template,store]=await Promise.all([getPreview(id,query.token||""),getStore()]);
 let product,category;
 if(template.kind==="product") {const slug=query.resource||(await getProducts("",1))[0]?.slug;if(slug)product=await getProduct(slug)}
 if(template.kind==="category")category=(await getCategories()).find(c=>c.slug===query.resource)||(await getCategories())[0];
 const adminOrigin=new URL(process.env.ADMIN_ORIGIN||"http://localhost:3020").origin;
 return <><Header themeId={template.document.theme}/><main id="main" className="sf-preview"><p className="sf-preview-label">پیش‌نمایش پیش‌نویس · {store.name||"فروشگاه"}</p>{template.kind==="product"&&!product&&<p>برای پیش‌نمایش قالب محصول، ابتدا یک محصول ثبت کنید.</p>}<PageRenderer template={template} context={{store,product,category}} product={product} categorySlug={category?.slug} preview/></main><Footer themeId={template.document.theme}/><PreviewInspector adminOrigin={adminOrigin} resourceId={product?.id??category?.id}/></>;
}
