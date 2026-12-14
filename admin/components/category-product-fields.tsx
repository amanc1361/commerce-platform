"use client";
import {useEffect,useState} from "react";
import {api} from "@/lib/api";
import {toLatinDigits} from "@/lib/format";

type Rule={attribute_id:string;required:boolean;selected:boolean};
type Definition={id:string;name:string;unit?:string;data_type:"option"|"text"|"number"|"boolean";options?:{id:string;label:string}[]};
type Field=Definition & {required:boolean};

function valueFor(field:Field, raw:string) {
  const value=raw.trim();
  if(!value)return null;
  switch(field.data_type){
    case "option": return {option_id:value};
    case "boolean": return {bool_value:value==="true"};
    case "number": {
      const decimal=toLatinDigits(value).replace("٫",".");
      if(!/^-?\d{1,14}(?:\.\d{1,4})?$/.test(decimal))return null;
      const number=Number(decimal);
      if(number.toFixed(4)!==decimal.replace(/^(-?)0+(?=\d)/,"$1").split(".")[0]+"."+(decimal.split(".")[1]??"").padEnd(4,"0"))return null;
      return {number_value:number};
    }
    default: return {text_value:value};
  }
}

export function CategoryProductFields({category,publish,entries,update}:{category:string;publish:boolean;entries:Record<string,string>;update:(id:string,raw:string)=>void}){
  const [fields,setFields]=useState<Field[]>();
  const [failed,setFailed]=useState(false);
  const [attempt,setAttempt]=useState(0);
  useEffect(()=>{
    const controller=new AbortController();
    const options={signal:controller.signal};
    Promise.all([api<Rule[]>(`/admin/categories/${category}/attributes`,options),api<Definition[]>("/admin/attributes",options)])
      .then(([rules,definitions])=>{
        const byId=new Map(definitions.map(d=>[d.id,d]));
        const selected=rules.filter(r=>r.selected).map(rule=>{
          const definition=byId.get(rule.attribute_id);
          if(!definition)throw new Error();
          return {...definition,required:rule.required};
        });
        if(!controller.signal.aborted)setFields(selected);
      }).catch(()=>{if(!controller.signal.aborted)setFailed(true)});
    return ()=>controller.abort();
  },[category,attempt]);
  if(!fields)return <div role="status">
    <input type="hidden" name="category_pending" value="1"/>
    {failed?<>ویژگی‌های دسته دریافت نشدند. <button type="button" onClick={()=>{setFailed(false);setAttempt(v=>v+1)}}>تلاش دوباره</button></>:"در حال دریافت ویژگی‌های دسته…"}
  </div>;
  if(!fields.length)return null;
  const values=fields.flatMap(field=>{
    const value=valueFor(field,entries[field.id]??"");
    return value?[{attribute_id:field.id,...value}]:[];
  });
  return <section className="product-panel">
    <h2>مشخصات این دسته</h2>
    <input type="hidden" name="category_values" value={JSON.stringify(values)}/>
    <div className="content-admin-inline">
      {fields.map(field=>{
        const value=entries[field.id]??"";
        const set=(raw:string)=>update(field.id,raw);
        const required=publish && field.required;
        const invalid=!!value.trim()&&!valueFor(field,value);
        return <label key={field.id}>{field.name}{field.unit?" ("+field.unit+")":""}
          {field.required && <small>برای انتشار الزامی است</small>}
          {field.data_type==="option" || field.data_type==="boolean" ?
            <select required={required} value={value} onChange={e=>set(e.target.value)}>
              <option value="">انتخاب کنید</option>
              {field.data_type==="boolean"?<><option value="true">بله</option><option value="false">خیر</option></>:
                field.options?.map(option=><option key={option.id} value={option.id}>{option.label}</option>)}
            </select> :
            <input required={required} value={value} inputMode={field.data_type==="number"?"decimal":"text"}
              onChange={e=>{
                const raw=e.target.value;
                e.target.setCustomValidity(raw && (!raw.trim() || !valueFor(field,raw))?"مقدار معتبر وارد کنید.":"");
                set(raw);
              }}/>}
          {invalid && <small role="alert">عدد معتبر با حداکثر چهار رقم اعشار وارد کنید.</small>}
        </label>;
      })}
    </div>
  </section>;
}
