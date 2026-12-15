"use client";
import {useRef} from "react";
import {readLandingSlides} from "./slider-content";
type Slide={id:string;image?:string;mobile_image?:string;alt?:string;href?:string;title:string;text:string;label?:string};
import {safeURL,type SectionComponent,type Section} from "@commerce/storefront-contract";

export const EditableSlider:SectionComponent=({section})=><SliderView section={section} slides={section.blocks??[]}/>;
export const EditableLandingSlider:SectionComponent=({section,context})=>{
 return <SliderView section={section} field="slides" slides={readLandingSlides(section,context)}/>;
};
function SliderView({section,slides:items,field}:{section:Section;slides:Slide[];field?:string}){
 const track=useRef<HTMLDivElement>(null);
 const slides=items.filter(item=>safeURL(item.image||"")||safeURL(item.mobile_image||""));
 if(!slides.length)return field&&process.env.NODE_ENV==="development"?<div className="commerce-slider commerce-slider-empty" data-commerce-field={field} role="status">برای نمایش اسلایدر، عکس اسلایدها را از پنل انتخاب کنید.</div>:null;
 function move(delta:number){
   const el=track.current;
   if(!el||!el.clientWidth)return;
   const index=Math.round(Math.abs(el.scrollLeft)/el.clientWidth);
   const target=(index+delta+slides.length)%slides.length;
   const rtl=getComputedStyle(el).direction==="rtl";
   el.scrollTo({left:target*el.clientWidth*(rtl?-1:1),behavior:window.matchMedia("(prefers-reduced-motion: reduce)").matches?"instant":"smooth"});
 }
 return <div className="commerce-slider" role="region" aria-label={section.settings.title||"اسلایدها"} aria-roledescription="اسلایدر" data-commerce-field={field} data-commerce-list={field}>
   <div ref={track} style={{display:"flex",overflowX:"auto",scrollSnapType:"x mandatory"}}>
    {slides.map(({id,image,mobile_image,alt,href,title,text,label},i)=>{
      const link=safeURL(href||"");
      const content=<>
       <picture>
        {safeURL(mobile_image||"")&&<source data-commerce-item-field={field?"mobile_image":undefined} media="(max-width: 767px)" srcSet={safeURL(mobile_image||"")}/>}
        <img data-commerce-item-field={field?"image":undefined} data-commerce-block-field={field?undefined:"image"} src={safeURL(image||"")||safeURL(mobile_image||"")} alt={alt??(title||"اسلاید "+(i+1))} loading={i?"lazy":"eager"} style={{display:"block",width:"100%"}}/>
       </picture>
       {title&&<strong data-commerce-item-field={field?"title":undefined} data-commerce-block-field={field?undefined:"title"}>{title}</strong>}
       {text&&<p data-commerce-item-field={field?"text":undefined} data-commerce-block-field={field?undefined:"text"}>{text}</p>}
      </>;
      return <div key={id} data-commerce-row={field?id:undefined} data-commerce-block={field?undefined:id} role="group" aria-roledescription="اسلاید" aria-label={`${i+1} از ${slides.length}`} style={{flex:"0 0 100%",minWidth:0,scrollSnapAlign:"start"}}>
       {link&&!label?<a href={link} data-commerce-item-field={field?"href":undefined} data-commerce-block-field={field?undefined:"href"}>{content}</a>:<>{content}{link&&label&&<a href={link} data-commerce-item-field={field?"label":undefined}>{label}</a>}</>}
      </div>;
    })}
   </div>
   {slides.length>1&&<div className="commerce-slider-controls">
    <button type="button" data-commerce-slide-nav="" onClick={()=>move(-1)}>اسلاید قبلی</button>
    <button type="button" data-commerce-slide-nav="" onClick={()=>move(1)}>اسلاید بعدی</button>
   </div>}
 </div>;
}
