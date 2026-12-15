"use client";
import {useRef} from "react";
import {safeURL,type SectionComponent} from "@commerce/storefront-contract";

export const EditableSlider:SectionComponent=({section})=>{
 const track=useRef<HTMLDivElement>(null);
 const slides=section.blocks?.filter(item=>safeURL(item.image||""))||[];
 if(!slides.length)return null;
 function move(delta:number){
   const el=track.current;
   if(!el||!el.clientWidth)return;
   const index=Math.round(Math.abs(el.scrollLeft)/el.clientWidth);
   const target=(index+delta+slides.length)%slides.length;
   const rtl=getComputedStyle(el).direction==="rtl";
   el.scrollTo({left:target*el.clientWidth*(rtl?-1:1),behavior:window.matchMedia("(prefers-reduced-motion: reduce)").matches?"instant":"smooth"});
 }
 return <div className="commerce-slider" role="region" aria-label={section.settings.title||"اسلایدها"}>
   <div ref={track} style={{display:"flex",overflowX:"auto",scrollSnapType:"x mandatory"}}>
    {slides.map(({id,image,href,title,text},i)=>{
      const link=safeURL(href||"");
      const content=<>
       <img data-commerce-block-field="image" src={safeURL(image||"")} alt={title||"اسلاید "+(i+1)} loading={i?"lazy":"eager"} style={{display:"block",width:"100%"}}/>
       {title&&<strong data-commerce-block-field="title">{title}</strong>}
       {text&&<p data-commerce-block-field="text">{text}</p>}
      </>;
      return <div key={id} data-commerce-block={id} style={{flex:"0 0 100%",minWidth:0,scrollSnapAlign:"start"}}>
       {link?<a href={link} data-commerce-block-field="href">{content}</a>:content}
      </div>;
    })}
   </div>
   {slides.length>1&&<div className="commerce-slider-controls">
    <button type="button" data-commerce-slide-nav="" onClick={()=>move(-1)}>اسلاید قبلی</button>
    <button type="button" data-commerce-slide-nav="" onClick={()=>move(1)}>اسلاید بعدی</button>
   </div>}
 </div>;
};
