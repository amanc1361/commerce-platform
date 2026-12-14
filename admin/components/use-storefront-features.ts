"use client";
import {useEffect, useState} from "react";

type Feature = "showcase" | "rows" | "gallery" | "menu" | "announcement";
export type StorefrontFeatures = Partial<Record<Feature,boolean>>;

// Missing declarations never revoke an existing editor or replace permissions.
export function useStorefrontFeatures() {
  const [features,setFeatures]=useState<StorefrontFeatures>({});
  const [revision,setRevision]=useState(0);
  useEffect(()=>{
    const controller=new AbortController();
    const timeout=setTimeout(()=>controller.abort(),3500);
    fetch("/commerce-editor.json",{cache:"no-store",credentials:"omit",signal:controller.signal})
      .then(async response=>{
        if(!response.ok)return;
        const data=await response.json();
        if(data?.version!==1 || !data.features || typeof data.features!=="object" || Array.isArray(data.features))return;
        if(!controller.signal.aborted)setFeatures(data.features);
      })
      .catch(()=>{}).finally(()=>clearTimeout(timeout));
    return ()=>{clearTimeout(timeout);controller.abort()};
  },[revision]);
  return {features,refreshFeatures:()=>{setFeatures({});setRevision(v=>v+1)}};
}
