import { getPreview,getStore,getProduct,getProducts,getCategories } from "@/lib/data";
import { Header } from "@/components/header";
import { Footer } from "@/components/footer";
import { PageRenderer } from "@/components/page-renderer";
import { PreviewInspector } from "@/components/preview-inspector";
import {previewRegion} from '@commerce/next-storefront/shared-regions';
import {sharedRegions} from '@/lib/shared-regions';
import {contentPageRoutes} from '@/lib/page-routes';
export const metadata={title:"پیش‌نمایش فروشگاه",robots:{index:false,follow:false},referrer:"no-referrer" as const};
export const dynamic="force-dynamic";
export default async function Preview({params,searchParams}:{params:Promise<{id:string}>;searchParams:Promise<{token?:string;resource?:string}>}){
 const [{id},query]=await Promise.all([params,searchParams]);
 const [template,store]=await Promise.all([getPreview(id,query.token||""),getStore()]);
 let product,category;
 if(template.kind==="product") {const slug=query.resource||(await getProducts("",1))[0]?.slug;if(slug)product=await getProduct(slug)}
 if(template.kind==="category")category=(await getCategories()).find(c=>c.slug===query.resource)||(await getCategories())[0];
 const adminOrigin=new URL(process.env.ADMIN_ORIGIN||"http://localhost:3020").origin;
 const pageRoutes=Object.values(contentPageRoutes).filter(route=>route.theme===template.document.theme&&template.document.sections.some(section=>route.sectionIDs.includes(section.id)));
 const pageRoute=pageRoutes.length===1?pageRoutes[0]:undefined;
 const region=previewRegion(sharedRegions,template),pathname=region?.paths.find(path=>!path.includes('*'))??(template.kind==='product'&&product?'/product/'+encodeURIComponent(product.slug):template.kind==='category'&&category?'/category/'+encodeURIComponent(category.slug):pageRoute?.pathname??'/');
 return <><Header themeId={template.document.theme} pathname={pathname} previewTemplate={region?.slot==='header'?template:undefined}/><main id="main" className="sf-preview"><p className="sf-preview-label">پیش‌نمایش پیش‌نویس · {region?.label??store.name??'فروشگاه'}</p>{template.kind==="product"&&!product&&<p>برای پیش‌نمایش قالب محصول، ابتدا یک محصول ثبت کنید.</p>}{!region&&<PageRenderer template={template} context={{store,product,category}} product={product} categorySlug={category?.slug} preview/>}</main><Footer themeId={template.document.theme} pathname={pathname} previewTemplate={region?.slot==='footer'?template:undefined}/><PreviewInspector adminOrigin={adminOrigin} resourceId={product?.id??category?.id}/></>;
}
