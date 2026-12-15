"use client";
import {completeAdminDraft} from "@/lib/admin-draft-events";
import {AdminDraftRecovery} from "./admin-draft-recovery";

import {useEffect,useRef,useState,type FormEvent} from "react";
import {createPortal} from "react-dom";
import {api,APIError} from "@/lib/api";
import {slugify} from "@/lib/catalog-slug";
import {useNavigationGuard} from "./admin-navigation-guard";

export type ProductReferenceItem={id:string;name:string;slug:string;parent_id:string};
type Props={
  kind:"brand"|"category";
  items:{id:string;name:string;parent_id?:string|null}[];
  disabled:boolean;
  onSelect:(id:string,created?:ProductReferenceItem)=>void;
};
const normalize=(text:string)=>text.trim().replace(/ك/g,"ک").replace(/[يى]/g,"ی").replace(/[\s\u200c]+/g," ").toLowerCase();

export function ProductReference(props:Props){
  const [open,setOpen]=useState(false);
  const title=props.kind==="brand"?"برند":"دسته";
  return <>
    <button className="reference-open" type="button" disabled={props.disabled} aria-haspopup="dialog"
      onClick={()=>setOpen(true)}>جست‌وجو یا افزودن {title}</button>
    {open && createPortal(<ReferenceDialog {...props} title={title} close={()=>setOpen(false)}/>,document.body)}
  </>;
}

function ReferenceDialog({items,title,kind,onSelect,close}:Props&{title:string;close:()=>void}){
  const dialog=useRef<HTMLDialogElement>(null);
  const [name,setName]=useState("");
  const [slug,setSlug]=useState("");
  const [parent,setParent]=useState("");
  const [expanded,setExpanded]=useState(false);
  const [saving,setSaving]=useState(false);
  const [error,setError]=useState("");
  const category=kind==="category";
  const query=normalize(name);
  const dirty=!!(query||slug||parent);
  useNavigationGuard(dirty,saving);
  useEffect(()=>{
    const node=dialog.current!;
    node.showModal();
    node.querySelector("input")?.focus();
    return ()=>node.close();
  },[]);
  const matches=items.filter(item=>normalize(item.name).includes(query));
  const exact=matches.filter(item=>normalize(item.name)===query&&(!category||(item.parent_id||"")===parent));
  const suggestions=exact.length?exact:matches;
  function select(id:string,created?:ProductReferenceItem){
    onSelect(id,created);
    close();
  }
  async function submit(event:FormEvent<HTMLFormElement>){
    event.preventDefault();
    event.stopPropagation();
    if(saving||!query)return;
    if(exact.length===1){select(exact[0].id);return}
    if(exact.length)return;
    setSaving(true);
    setError("");
    try{
      const data={name:name.trim(),slug:slug||slugify(name)||kind+"-"+crypto.randomUUID()};
      const created=await api<{id:string;name:string;slug:string}>(category?"/admin/categories":"/admin/brands",{
        method:"POST",body:JSON.stringify(category?{...data,parent_id:parent||null}:data),
      });
      await completeAdminDraft(`product-reference:${kind}`);select(created.id,{...data,...created,parent_id:parent});
    }catch(cause){
      if(cause instanceof APIError&&cause.status===409)setExpanded(true);
      setError(cause instanceof APIError&&cause.status===409
        ?"این مورد ثبت نشد. نام و نشانی را بررسی کنید یا از فهرست انتخاب کنید."
        :cause instanceof Error?cause.message:"ثبت انجام نشد. دوباره تلاش کنید.");
      setSaving(false);
    }
  }
  function cancel(){
    if(!saving&&(!dirty||window.confirm("اطلاعات واردشده در این پنجره کنار گذاشته شود؟")))close();
  }
  return <dialog ref={dialog} className="reference-dialog" dir="rtl" aria-label={"انتخاب یا افزودن "+title}
    onCancel={event=>{event.preventDefault();cancel()}}>
    <form onSubmit={submit} onChange={event=>{event.stopPropagation();setError("")}}>
<AdminDraftRecovery id={`product-reference:${kind}`} label={`ساخت ${title}`} value={{name,slug,parent,expanded}} baseline={null} dirty={dirty} busy={saving} restore={v=>{setName(v.name);setSlug(v.slug);setParent(v.parent);setExpanded(v.expanded)}}/><h2>انتخاب یا افزودن {title}</h2>
      <fieldset disabled={saving}>
        <label>نام {title}<input value={name} onChange={e=>setName(e.target.value)} required autoComplete="off" placeholder="برای جست‌وجو نام را بنویسید"/></label>
        {category&&<label>دستهٔ بالاتر<select value={parent} onChange={e=>setParent(e.target.value)}>
          <option value="">بدون دستهٔ بالاتر</option>
          {items.map(item=><option key={item.id} value={item.id}>{item.name}</option>)}
        </select></label>}
        {suggestions.length>0&&<div className="reference-results">
          {suggestions.slice(0,8).map(item=><button type="button" key={item.id} onClick={()=>select(item.id)}>
            {item.name}{item.parent_id&&<small> در {items.find(row=>row.id===item.parent_id)?.name}</small>}
          </button>)}
          {suggestions.length>8&&<small>برای محدود کردن فهرست نام دقیق‌تری بنویسید.</small>}
        </div>}
        {exact.length>0?<p role="status">این {title} قبلاً ثبت شده است. از فهرست انتخاب کنید.</p>:<>
          <details open={expanded} onToggle={event=>setExpanded(event.currentTarget.open)}><summary>نشانی اختصاصی (اختیاری)</summary>
            <label>شناسهٔ انگلیسی<input dir="ltr" value={slug} onChange={e=>setSlug(e.target.value)} pattern="[a-z0-9]+(?:-[a-z0-9]+)*" placeholder={slugify(name)||"ساخت خودکار"}/></label>
          </details>
          <small>{title} جدید در فروشگاه ثبت می‌شود. برای اتصال آن به محصول، محصول را هم ذخیره کنید.</small>
        </>}
        {error&&<p role="alert">{error}</p>}
        <footer>
          <button type="submit" disabled={!query||exact.length>1}>{saving?"در حال ثبت…":exact.length?"انتخاب "+title:"افزودن و انتخاب "+title}</button>
          <button type="button" onClick={cancel}>انصراف</button>
        </footer>
      </fieldset>
    </form>
  </dialog>;
}
