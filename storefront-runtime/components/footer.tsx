import { getStore } from "@/lib/data";
import { installedTheme } from "@/lib/themes";
import {SharedRegion,resolveRegion,type RegionProps} from './shared-region';
export async function Footer({themeId=process.env.STOREFRONT_THEME||"reference",pathname='/',previewTemplate}:RegionProps){
 const region=resolveRegion('footer',themeId,pathname,previewTemplate);
 if(region)return <SharedRegion region={region} previewTemplate={previewTemplate}/>;
 const store=await getStore(),Component=installedTheme(themeId).Footer;return <Component store={store}/>;
}
