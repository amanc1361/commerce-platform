"use client";
import {useCallback,useEffect,useRef,useState} from "react";
import {changeForm,FormConflict,type FormSummary,type FormValues} from "@/lib/product-form-drafts";
import {productAccount} from "@/lib/product-recovery";

export function useProductFormBackup(initial:FormSummary|undefined,id:string,values:FormValues,enabled:boolean){
  const summary=useRef(initial);
  const queue=useRef(Promise.resolve());
  const timer=useRef<number|undefined>(undefined);
  const [notice,setNotice]=useState("");
  const paused=useRef(false);
  const uncertain=useRef(initial?.sending??false);
  const latest=useRef(0);
  const write=useCallback((data?:FormValues,sending=false)=>{
    window.clearTimeout(timer.current);
    const edit=++latest.current;
    const operation=queue.current.then(async()=>{
      if(!data){
        if(summary.current)await changeForm(summary.current);
        summary.current=undefined;
        setNotice("");
        return;
      }
      const previous=summary.current??{id,owner:await productAccount(),version:0,name:"",expires:0,sending:false};
      if(sending&&summary.current&&await productAccount()!==previous.owner)throw new FormConflict();
      try{
        summary.current=await changeForm(previous,data,sending||uncertain.current);
      }catch(error){
        // If a larger gallery exhausts the quota, reserve the existing version
        // before submitting. Keep the older files until the server confirms.
        if(!sending||!previous.version||!(error instanceof DOMException)||error.name!=="QuotaExceededError")throw error;
        summary.current=await changeForm(previous,data,true,true);
      }
      if(!sending&&edit===latest.current)setNotice("فرم در این مرورگر ذخیره شد. تا ۲۴ ساعت از آخرین تغییر قابل بازیابی است.");
    });
    queue.current=operation.catch(error=>{
      setNotice(error instanceof FormConflict?error.message:"ذخیرهٔ محلی ممکن نشد. تا ثبت محصول، این صفحه را باز نگه دارید.");
    });
    return operation;
  },[id]);
  useEffect(()=>{
    if(!enabled||!id||paused.current)return;
    latest.current++;
    setNotice("در حال ذخیرهٔ فرم در مرورگر…");
    const save=()=>{
      if(paused.current||timer.current===undefined)return;
      timer.current=undefined;
      void write(values).catch(()=>{});
    };
    timer.current=window.setTimeout(save,350);
    const hide=()=>{if(document.hidden)save()};
    document.addEventListener("visibilitychange",hide);
    return ()=>{
      window.clearTimeout(timer.current);
      document.removeEventListener("visibilitychange",hide);
    };
  },[enabled,id,values,write]);
  return {
    notice,
    async leave(){
      if(!enabled)return true;
      try{await write(values);return true}
      catch{return window.confirm("تغییرات اخیر در مرورگر ذخیره نشدند. خارج می‌شوید؟")}
    },
    confirmSubmission(){
      return !uncertain.current||window.confirm("پاسخ ثبت قبلی دریافت نشد. اگر فهرست را بررسی کرده‌اید و محصول ثبت نشده، درخواست دوباره ارسال شود؟");
    },
    async begin(){
      paused.current=true;
      try{await write(values,true)}
      catch(error){
        if(error instanceof FormConflict||summary.current){paused.current=false;throw error}
        // New forms can still be submitted when the browser blocks storage.
      }
    },
    retry(unknown:boolean){paused.current=false;uncertain.current=unknown},
    async clear(){
      paused.current=true;
      try{await write()}catch(error){paused.current=false;throw error}
    }
  };
}
