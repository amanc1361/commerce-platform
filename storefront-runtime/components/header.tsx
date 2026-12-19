import { getStore,getCategories } from "@/lib/data";
import { installedTheme } from "@/lib/themes";
import {CategoryNavigation} from "./category-navigation";
import {SharedRegion,resolveRegion,type RegionProps} from './shared-region';
async function Categories(){
 try{return <CategoryNavigation categories={await getCategories()}/>}
 catch{return <nav className="commerce-category-navigation" aria-label="دسته‌های محصولات"><p role="status">دریافت دسته‌بندی‌ها موقتاً امکان‌پذیر نیست.</p></nav>}
}
export async function Header({themeId=process.env.STOREFRONT_THEME||"reference",pathname='/',previewTemplate}:RegionProps){
 const region=resolveRegion('header',themeId,pathname,previewTemplate);
 if(region)return <SharedRegion region={region} previewTemplate={previewTemplate}/>;
 const store=await getStore(),Component=installedTheme(themeId).Header;
 return <><Component store={store}/><Categories/></>;
}
