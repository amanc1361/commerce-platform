"use client";

import {useEffect,useRef,useState} from "react";
import {ImagePlus, X} from "lucide-react";
import {api} from "@/lib/api";
import {uploadProductImage} from "@/lib/admin-media";

export type PhotoJob = {sku:string; title:string; file:File};
export type BoundPhoto = {id:string; url:string; alt:string; variant_id:string; kind:string};

function Thumbnail({file}:{file:File}) {
  const [url,setURL]=useState("");
  useEffect(()=>{
    const next=URL.createObjectURL(file);
    setURL(next);
    return ()=>URL.revokeObjectURL(next);
  },[file]);
  return url ? <img src={url} alt={file.name}/> : null;
}

export function VariantRowPhotos({title,files,existing,change}:{
  title:string;files:File[];existing:BoundPhoto[];change:(files:File[])=>void;
}) {
  const input=useRef<HTMLInputElement>(null);
  const [error,setError]=useState("");
  return <div className="variant-row-photos">
    {existing.map(photo=><img key={photo.id} src={photo.url} alt={photo.alt || title}/>)}
    {files.map((file,index)=><span key={file.name+file.lastModified+file.size}>
      <Thumbnail file={file}/>
      <button type="button" aria-label={`حذف ${file.name} از ${title}`} onClick={()=>change(files.filter((_,i)=>i!==index))}><X size={12}/></button>
    </span>)}
    <button type="button" className="variant-photo-add" title={`افزودن عکس برای ${title}`} aria-label={`افزودن عکس برای ${title}`} onClick={()=>input.current?.click()}><ImagePlus size={18}/></button>
    <input ref={input} type="file" hidden multiple aria-label={`انتخاب عکس‌های ${title}`} accept="image/jpeg,image/png,image/webp,image/gif" onChange={event=>{
      const picked=Array.from(event.target.files || []);
      event.target.value="";
      const valid=picked.filter(file=>["image/jpeg","image/png","image/webp","image/gif"].includes(file.type)&&file.size<=8*1024*1024);
      setError(valid.length===picked.length?"":"تصویر باید JPG، PNG، WebP یا GIF و حداکثر ۸ مگابایت باشد.");
      const combined=[...files];
      for(const file of valid) if(!combined.some(previous=>previous.name===file.name&&previous.size===file.size&&previous.lastModified===file.lastModified))combined.push(file);
      if(combined.length!==files.length)change(combined);
    }}/>
    {error && <small role="alert">{error}</small>}
  </div>;
}

// Keep the uncompleted jobs when retrying after a partial media upload.
export function photoUploadTask(productId:string,photos:PhotoJob[],onSaved?:()=>Promise<void>) {
  let index=0;
  return async ()=>{
    if(index===photos.length)return;
    const product=await api<{variants:{id:string;sku:string}[];media:{position:number}[]}>(`/admin/products/${productId}`);
    let position=Math.max(-1,...product.media.map(item=>item.position))+1;
    const ids=new Map(product.variants.map(variant=>[variant.sku,variant.id]));
    while(index<photos.length){
      const {sku,title,file}=photos[index];
      const variantId=ids.get(sku.trim());
      if(!variantId)throw new Error(`تنوع «${title}» پیدا نشد.`);
      try {
        await uploadProductImage(productId,file,position,false,{variant_id:variantId,option_id:""});
      } catch(error) {
        throw new Error(`عکس «${title}» ذخیره نشد. ${error instanceof Error?error.message:""}`);
      }
      index++;position++;await onSaved?.();
    }
  };
}
