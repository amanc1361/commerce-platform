// Bundle the same React components designers use, without a running storefront.
import {rolldown} from "rolldown";
import {resolve} from "node:path";
import {readFileSync} from "node:fs";
// Optional trusted output of the kit's swiper-demo.jsx conversion.
const sample=process.env.SWIPER_KIT;
const cards=process.argv[2];
const bundle=await rolldown({
 input:"virtual:slider-preview",
 onLog(level,log,handler){if(log.code!=="MODULE_LEVEL_DIRECTIVE")handler(level,log)},
 resolve:{alias:{"@commerce/next-storefront/editable":resolve("../packages/next-storefront/editable.tsx"),"@commerce/storefront-contract":resolve("../packages/storefront-contract/index.ts"),react:resolve("node_modules/react")}},
 transform:{jsx:{runtime:"automatic"},define:{"process.env.NODE_ENV":'"production"'}},
 plugins:[{
  name:"slider-preview",
  resolveId(id){if(id==="virtual:slider-preview")return resolve("slider-preview.jsx")},
  load(id){
   if(sample&&id.endsWith(".css"))return {moduleType:"js",code:`
     const style=document.createElement("style");style.textContent=${JSON.stringify(readFileSync(id,"utf8"))};document.head.append(style);
   `};
   if(id===resolve("slider-preview.jsx"))return `
    import {createRoot} from "react-dom/client";
    ${cards?`import * as generated from ${JSON.stringify(resolve(cards,"component.tsx"))}; const EditableSlider=Object.values(generated)[0];`:sample?`import {Imported_sale as EditableSlider} from ${JSON.stringify(resolve(sample,"theme/imported-sale.tsx"))};`:
     'import {EditableSlider} from "../packages/next-storefront/slider";'}
    import {CommercePreviewInspector} from "../packages/next-storefront/preview";
    createRoot(document.querySelector("main")).render(<>
      <CommercePreviewInspector adminOrigin={window.adminOrigin}/>
      <section data-section-id={window.banner.id}><EditableSlider section={window.banner}/></section>
    </>);
  `}
 }]
});
try{
 const {output}=await bundle.generate({format:"iife"});
 process.stdout.write(output[0].code);
}finally{await bundle.close()}
