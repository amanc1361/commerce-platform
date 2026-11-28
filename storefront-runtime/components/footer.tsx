import { getStore } from "@/lib/data";
import { installedTheme } from "@/lib/themes";
export async function Footer({themeId=process.env.STOREFRONT_THEME||"reference"}:{themeId?:string}){const store=await getStore();const Component=installedTheme(themeId).Footer;return <Component store={store}/>}
