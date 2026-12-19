import pages from '@/theme/content-pages.json';
import routes from '@/theme/page-routes.json';
import type {Document} from '@commerce/storefront-contract';
type ContentPageRoute={pathname:string;sectionIDs:string[];theme:string};
export const contentPageRoutes:Record<string,ContentPageRoute>=Object.fromEntries(
 Object.entries(pages as unknown as Record<string,Document>).map(([key,document])=>{
  const pathname=(routes as Record<string,string>)[key]??'/pages/'+encodeURIComponent(key);
  if(!pathname.startsWith('/')||pathname.startsWith('//')||/[?#*\\]/.test(pathname)||pathname.includes('..'))throw Error('Invalid content page route');
  return [key,{pathname,sectionIDs:document.sections.map(section=>section.id),theme:document.theme}];
 })
);
export function contentPagePath(key:string){return contentPageRoutes[key]?.pathname??'/pages/'+encodeURIComponent(key)}
