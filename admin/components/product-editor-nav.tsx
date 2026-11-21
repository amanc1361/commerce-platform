"use client";

import {useEffect, useRef, useState} from "react";
import {FileText, SlidersHorizontal, Layers, Package, Image, ShieldCheck, Search, Link2} from "lucide-react";

const sections = [
  ["admin-product-info","اطلاعات",FileText],
  ["admin-product-features","ویژگی‌ها",SlidersHorizontal],
  ["variant-matrix","ماتریس تنوع‌ها",Layers],
  ["admin-product-variants","قیمت و موجودی",Package],
  ["admin-product-media","رسانه‌ها",Image],
  ["service-info","گارانتی و نصب",ShieldCheck],
  ["admin-product-seo","سئو",Search],
  ["admin-product-related","پیشنهادهای مرتبط",Link2],
] as const;

export function ProductEditorNav(){
  const nav=useRef<HTMLElement>(null);
  const [active,setActive]=useState<string>(sections[0][0]);
  useEffect(()=>{
    const targets=sections.map(([id])=>document.getElementById(id)).filter((el):el is HTMLElement=>!!el);
    let frame=0;
    const update=()=>{
      const edge=(nav.current?.getBoundingClientRect().bottom??0)+32;
      const current=targets.filter(el=>el.getBoundingClientRect().top<=edge).pop();
      setActive(current?.id??sections[0][0]);
      frame=0;
    };
    const schedule=()=>{if(!frame)frame=requestAnimationFrame(update)};
    schedule();document.addEventListener("scroll",schedule,true);window.addEventListener("resize",schedule);
    return ()=>{cancelAnimationFrame(frame);document.removeEventListener("scroll",schedule,true);window.removeEventListener("resize",schedule)};
  },[]);
  return <nav ref={nav} className="admin-product-jump" aria-label="بخش‌های ویرایش محصول">
    {sections.map(([id,label,Icon])=><a key={id} href={"#"+id} aria-current={active===id?"location":undefined}
      onClick={()=>{const target=document.getElementById(id);if(target instanceof HTMLDetailsElement)target.open=true;setActive(id)}}>
      <Icon size={16} aria-hidden="true"/>{label}
    </a>)}
  </nav>;
}
