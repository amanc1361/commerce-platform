"use client";
import {useEffect,useRef,useState} from "react";
import Link from "next/link";
import {Search,X,ArrowUpLeft} from "lucide-react";
import {adminNavigation,adminTasks} from "@/lib/admin-navigation";

export function AdminTaskSearch({permissions,guard}:{permissions:string[];guard:(event:{preventDefault:()=>void})=>boolean}){
  const dialog=useRef<HTMLDialogElement>(null);
  const input=useRef<HTMLInputElement>(null);
  const [query,setQuery]=useState("");
  const [visible,setVisible]=useState(false);
  const matches=visible?adminTasks(permissions,query):[];
  function open(){
    setVisible(true);
    setQuery("");
    dialog.current?.showModal();
    input.current?.focus();
    dialog.current?.querySelector("nav")?.scrollTo(0,0);
  }
  useEffect(()=>{
    function key(e:KeyboardEvent){
      if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==="k"&&!document.querySelector("dialog[open],.admin-sidebar.is-open")){
        e.preventDefault();open();
      }
    }
    document.addEventListener("keydown",key);
    return ()=>document.removeEventListener("keydown",key);
  },[]);
  return <>
    <button className="work-search" aria-haspopup="dialog" aria-keyshortcuts="Control+k Meta+k" onClick={open}>
      <Search size={18}/><span>جست‌وجو در پنل</span><kbd dir="ltr">Ctrl K</kbd>
    </button>
    <dialog onClose={()=>setVisible(false)} className="work-finder" ref={dialog} aria-label="جست‌وجو در پنل" onKeyDown={e=>{
      const links=Array.from(dialog.current!.querySelectorAll<HTMLAnchorElement>("nav a"));
      const index=links.indexOf(document.activeElement as HTMLAnchorElement);
      if(e.key==="ArrowDown"||e.key==="ArrowUp"){
        e.preventDefault();
        const next=e.key==="ArrowDown"?index+1:index-1;
        (links[next]??input.current)?.focus();
      }else if(e.key==="Enter"&&e.target===input.current&&!e.nativeEvent.isComposing){
        e.preventDefault();links[0]?.click();
      }
    }}>
      <header><Search size={20}/><input ref={input} value={query} aria-label="نام بخش یا کار" placeholder="مثلاً ثبت کالا، ارسال یا لوگو" onChange={e=>{
        setQuery(e.target.value);dialog.current?.querySelector("nav")?.scrollTo(0,0);
      }}/><button aria-label="بستن جست‌وجو" onClick={()=>dialog.current?.close()}><X size={20}/></button></header>
      <nav aria-label="نتایج جست‌وجو">
        {matches.map(t=><Link key={t.href} prefetch={false} href={t.href} onNavigate={e=>{if(guard(e))dialog.current?.close()}}>
          <span>{t.label}</span><small>{t.query?adminNavigation[t.section].label:""}</small><ArrowUpLeft size={16}/>
        </Link>)}
        {visible&&!matches.length&&<p role="status">در بخش‌های در دسترس شما نتیجه‌ای پیدا نشد.</p>}
      </nav>
    </dialog>
  </>;
}
