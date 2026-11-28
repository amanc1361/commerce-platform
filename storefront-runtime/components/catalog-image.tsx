"use client";

import Image,{type ImageProps} from "next/image";
import {ImageIcon} from "lucide-react";
import {useState} from "react";

type Props=Omit<ImageProps,"onError">&{fallbackLabel:string};

export function CatalogImage({fallbackLabel,...props}:Props){
  const [failed,setFailed]=useState(false);
  if(failed)return <span className="catalog-image-fallback" role="img" aria-label={`تصویر ${fallbackLabel} در منبع موجود نیست`}><ImageIcon/><small>{fallbackLabel}</small></span>;
  return <Image {...props} onError={()=>setFailed(true)}/>;
}
