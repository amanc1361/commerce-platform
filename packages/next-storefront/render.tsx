import "server-only";
import type {Context,Template,Theme} from "@commerce/storefront-contract";
import type {CommerceStorefront} from "./server";

export async function CommerceSections({commerce,template,themes,context,categorySlug="",preview=false}:{commerce:CommerceStorefront;template:Template;themes:Record<string,Theme>;context:Context;categorySlug?:string;preview?:boolean}){
 const document=template.document,theme=themes[document.theme];if(document.version!==1||!theme||theme.id!==document.theme||theme.contractVersion!==1)throw new Error("Theme is not installed or contract version is incompatible");
 const version=document.theme_version||"1.0.0";
 const manifest=await commerce.getManifest(document.theme,version);
 if(manifest.id!==document.theme||manifest.version!==version||manifest.contract_version!==1)throw new Error("Theme manifest identity or contract version does not match the document");
 return <div className={`sf-theme sf-theme-${document.theme}`}>{await Promise.all(document.sections.filter(section=>!section.hidden).map(async section=>{
  const Component=theme.sections[section.type],definition=manifest.sections.find(s=>s.type===section.type);
  if(!Component||!definition)throw new Error(`Theme section ${section.type} is missing from the component registry or manifest`);
  if(definition.kinds?.length&&!definition.kinds.includes(template.kind))throw new Error(`Theme section ${section.type} is not allowed on ${template.kind}`);
  if(theme.contentOnlySections?.includes(section.type))return null;
  const products=definition.data==="products"?await commerce.getProducts(section.settings.category||categorySlug,Number(section.settings.limit||8)):undefined;
  return <section key={section.id} id={`section-${section.id}`} className="sf-section" data-section-id={preview?section.id:undefined}><Component section={section} context={{...context,document,...(products===undefined?{}:{products})}}/></section>;
 }))}</div>;
}
