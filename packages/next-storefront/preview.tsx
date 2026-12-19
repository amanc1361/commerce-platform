"use client";
import {useEffect} from "react";
import {parseImageCandidates} from "./responsive-images.mjs";

export function CommercePreviewInspector({adminOrigin,resourceId}:{adminOrigin:string;resourceId?:string}) {
  useEffect(() => {
    function click(event: MouseEvent) {
      if (!(event.target instanceof Element)) return;
      if(event.target.closest('[data-commerce-preview-ignore="true"]')){event.preventDefault();event.stopPropagation();return;}
      if (event.target.closest('button[type="button"][data-commerce-slide-nav]')) return;
      const navigation=event.target.closest(".swiper-button-next,.swiper-button-prev,.swiper-pagination-bullet");
      if(navigation?.closest("[data-commerce-swiper]")&&!navigation.closest("[data-commerce-block]"))return;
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
      let field = event.target.closest<HTMLElement>("[data-commerce-field],[data-commerce-background],[data-commerce-item-field]");
      if(event.target instanceof HTMLImageElement && event.target.parentElement?.tagName==="PICTURE"){
        const image=event.target;
        for(const candidate of event.target.parentElement.querySelectorAll("source[data-commerce-field],source[data-commerce-item-field]")){
          if(!(candidate instanceof HTMLSourceElement)||!candidate.srcset)continue;
          if(candidate.media&&!window.matchMedia(candidate.media).matches)continue;
          try{
            const matches=parseImageCandidates(candidate.srcset).some(item=>new URL(item.url,document.baseURI).href===image.currentSrc);
            if(matches){field=candidate;break;}
          }catch{ /* Unsupported syntax keeps the image's own field selectable. */ }
        }
      }
      document.querySelectorAll("[data-section-id][data-selected]").forEach(node => node.removeAttribute("data-selected"));
      section.dataset.selected = "true";
      const list=event.target.closest<HTMLElement>("[data-commerce-list]");
      const row=event.target.closest<HTMLElement>("[data-commerce-row]");
      const cell=field?.closest<HTMLElement>("[data-commerce-item-field]");
      if(list&&row&&cell&&section.contains(list)&&list.contains(row)&&row.contains(cell)){
        window.parent.postMessage({type:"commerce:select-section",id:section.dataset.sectionId,resourceId,
          field:list.dataset.commerceList,rowId:row.dataset.commerceRow,itemField:cell.dataset.commerceItemField},adminOrigin);
        return;
      }
      const block = event.target.closest<HTMLElement>("[data-commerce-block]");
      const part = event.target.closest<HTMLElement>("[data-commerce-block-field]");
      if (block && section.contains(block) && part && block.contains(part)) {
        const blockField = part.dataset.commerceBlockField;
        if (blockField === "title" || blockField === "text" || blockField === "image" || blockField === "href") {
          if (block instanceof HTMLDetailsElement && event.target.closest("summary")?.parentElement === block)
            block.open = !block.open;
          window.parent.postMessage({
            type: "commerce:select-section", id: section.dataset.sectionId, resourceId,
            blockId: block.dataset.commerceBlock, blockField,
          }, adminOrigin);
          return;
        }
      }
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
