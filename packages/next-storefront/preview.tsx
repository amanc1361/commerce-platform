"use client";
import {useEffect} from "react";
export function CommercePreviewInspector({adminOrigin}:{adminOrigin:string}){
 useEffect(()=>{const click=(event:MouseEvent)=>{const section=event.target instanceof Element?event.target.closest<HTMLElement>("[data-section-id]"):null;if(!section)return;event.preventDefault();event.stopPropagation();document.querySelectorAll('[data-selected]').forEach(element=>element.removeAttribute('data-selected'));section.dataset.selected='true';window.parent.postMessage({type:'commerce:select-section',id:section.dataset.sectionId},adminOrigin)};document.addEventListener('click',click,true);return()=>document.removeEventListener('click',click,true)},[adminOrigin]);return null;
}
