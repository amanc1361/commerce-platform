import type {Context,Section} from "@commerce/storefront-contract";
import {readContentList} from "./content";
import {landingSliderField} from "./slider-definition.mjs";

export type LandingSlide={id:string;image:string;mobile_image:string;alt:string;title:string;text:string;href:string;label:string};

/** Read the same managed content in a custom Swiper/carousel without replacing
 * its layout, effects or navigation. Empty image slots stay available to edit. */
export function readLandingSlides(section:Section,context:Context):LandingSlide[]{
 return readContentList(section,"slides",landingSliderField,"page",context).map(row=>({
  id:row.id,image:row.image??"",mobile_image:row.mobile_image??"",alt:row.alt??"",
  title:row.title??"",text:row.text??"",href:row.href??"",label:row.label??""
 }));
}

/** Markers consumed by the existing preview inspector; no component execution
 * or registration is performed by these helpers. */
export const landingSlidesMarker={"data-commerce-field":"slides","data-commerce-list":"slides"} as const;
export function landingSlideMarker(slide:Pick<LandingSlide,"id">){return {"data-commerce-row":slide.id}}
export function landingSlideField(field:Exclude<keyof LandingSlide,"id">){return {"data-commerce-item-field":field}}
