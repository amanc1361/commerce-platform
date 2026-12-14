"use client";
import {useEffect} from "react";

export function CommercePreviewInspector({adminOrigin,resourceId}:{adminOrigin:string;resourceId?:string}) {
  useEffect(() => {
    function click(event: MouseEvent) {
      if (!(event.target instanceof Element)) return;
      const section = event.target.closest<HTMLElement>("[data-section-id]");
      if (!section) {
        const area=event.target.closest<HTMLElement>("[data-commerce-store]")?.dataset.commerceStore;
        if(!area)return;
        event.preventDefault();
        event.stopPropagation();
        window.parent.postMessage({type:"commerce:select-store",area,resourceId},adminOrigin);
        return;
      }
      event.preventDefault();
      event.stopPropagation();
      let field = event.target.closest<HTMLElement>("[data-commerce-field],[data-commerce-background]");
      if(event.target instanceof HTMLImageElement && event.target.parentElement?.tagName==="PICTURE"){
        const image=event.target;
        for(const candidate of event.target.parentElement.querySelectorAll("source[data-commerce-field]")){
          if(!(candidate instanceof HTMLSourceElement)||!candidate.srcset||/[\s,]/.test(candidate.srcset))continue;
          if(candidate.media&&!window.matchMedia(candidate.media).matches)continue;
          if(URL.canParse(candidate.srcset,document.baseURI)&&new URL(candidate.srcset,document.baseURI).href===image.currentSrc){
            field=candidate;
            break;
          }
        }
      }
      document.querySelectorAll("[data-section-id][data-selected]").forEach(node => node.removeAttribute("data-selected"));
      section.dataset.selected = "true";
      const variable=field?.dataset.commerceBackground;
      const key=field&&variable?getComputedStyle(field).getPropertyValue(variable).trim():field?.dataset.commerceField;
      window.parent.postMessage({
        type: "commerce:select-section",
        id: section.dataset.sectionId,
        resourceId,
        field: field && section.contains(field) && (!variable||key!=="none") ? key : undefined,
      }, adminOrigin);
    }
    document.addEventListener("click", click, true);
    return () => document.removeEventListener("click", click, true);
  }, [adminOrigin,resourceId]);
  return null;
}
