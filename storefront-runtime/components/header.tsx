import { getStore } from "@/lib/data";
import { installedTheme } from "@/lib/themes";
export async function Header({themeId=process.env.STOREFRONT_THEME||"reference"}:{themeId?:string}){const store=await getStore();const Component=installedTheme(themeId).Header;return <Component store={store}/>}
