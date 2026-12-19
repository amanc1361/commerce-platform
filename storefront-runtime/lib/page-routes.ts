export type ContentPageRoute={pathname:string;sectionIDs:string[];theme:string};
export const contentPageRoutes:Record<string,ContentPageRoute>={};
export function contentPagePath(key:string){return contentPageRoutes[key]?.pathname??'/pages/'+encodeURIComponent(key)}
