"use client";

import {useState} from "react";
import {displayToman,editToman,parseToman} from "@/lib/catalog-money";

// Fields display tomans. FormData and change callbacks always carry integer rials.
export function AdminMoneyInput({name,label,initialText,defaultValue,required=false,placeholder="۰",onValueChange,min=0,max=Number.MAX_SAFE_INTEGER}:{
  name:string;label:string;initialText?:string;defaultValue?:number|null;required?:boolean;placeholder?:string;
  onValueChange?:(value:string)=>void;min?:number;max?:number;
}){
  const [text,setText]=useState(initialText??(defaultValue==null?"":displayToman(defaultValue)));
  const rial=parseToman(text);
  function errorFor(raw:string,amount:number|null){
    if(!raw)return "";
    if(amount===null)return "مبلغ را به تومان با حداکثر یک رقم اعشار وارد کنید.";
    if(amount<min)return "مبلغ باید بیشتر از صفر باشد.";
    if(amount>max)return "حداکثر مبلغ "+displayToman(max)+" تومان است.";
    return "";
  }
  const error=errorFor(text,rial);
  return <div className="admin-money-input">
    <input type="hidden" name={name} value={error?"":rial??""}/>
    <div className="admin-money-control" data-filled={!!text}>
      <input data-money-name={name} aria-label={label+" به تومان"} inputMode="decimal" autoComplete="off" dir="ltr"
        ref={input=>{input?.setCustomValidity(error)}} required={required} value={text} placeholder={placeholder} aria-invalid={!!error}
        onBlur={()=>{if(!error&&rial!==null)setText(displayToman(rial))}}
        onChange={event=>{
          const raw=editToman(text,event.target.value,event.nativeEvent as InputEvent);
          const amount=parseToman(raw);
          const invalid=errorFor(raw,amount);
          event.target.setCustomValidity(invalid);
          setText(raw);
          onValueChange?.(invalid||amount===null?"":String(amount));
        }}/>
      <span>تومان</span>
    </div>
    {error?<small role="alert">{error}</small>:rial!==null?<small>معادل {rial.toLocaleString("fa-IR")} ریال</small>:null}
  </div>;
}
