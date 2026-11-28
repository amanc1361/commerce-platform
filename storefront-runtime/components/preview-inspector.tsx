"use client";
import { useEffect } from "react";
export function PreviewInspector({adminOrigin}:{adminOrigin:string}){
 useEffect(()=>{
  const click=(event:MouseEvent)=>{const element=event.target instanceof Element?event.target.closest<HTMLElement>("[data-section-id]"):null;if(!element)return;event.preventDefault();event.stopPropagation();document.querySelectorAll("[data-selected]").forEach(item=>item.removeAttribute("data-selected"));element.setAttribute("data-selected","true");window.parent.postMessage({type:"commerce:select-section",id:element.dataset.sectionId},adminOrigin)};
  document.addEventListener("click",click,true);return()=>document.removeEventListener("click",click,true);
 },[adminOrigin]);return null;
}
