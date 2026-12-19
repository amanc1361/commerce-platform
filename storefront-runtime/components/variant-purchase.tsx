"use client";
import {Price} from "@commerce/storefront-contract/price";

import {useEffect,useState} from "react";

import type {Product} from "@/lib/types";
import {AddToCart} from "./add-to-cart";

export function VariantPurchase({product,initialVariant=""}:{product:Product;initialVariant?:string}){
  const variants = product.variants ?? [];
  const initial = variants.find(item => item.id === initialVariant) ?? (variants.length === 1 ? variants[0] : undefined);
  const [selected,setSelected] = useState(initial?.id ?? "");
  const [choices,setChoices] = useState<Record<string,string>>(initial?.attributes ?? {});
  const axes = Object.keys(variants[0]?.attributes ?? {});
  const useAxes = axes.length > 0 && variants.every(item =>
    axes.every(axis => item.attributes?.[axis]) && Object.keys(item.attributes).length === axes.length);
  const matches = (choice: Record<string,string>) => variants.filter(item =>
    Object.entries(choice).every(([axis,value]) => item.attributes[axis] === value));
  const visible = useAxes ? matches(choices) : variants;
  function choose(index:number,value:string) {
    const next = Object.fromEntries(axes.slice(0,index).map(axis => [axis,choices[axis]]));
    if (value) next[axes[index]] = value;
    setChoices(next);
    const compatible = matches(next);
    setSelected(compatible.length === 1 ? compatible[0].id : "");
  }
  const variant = variants.find(item=>item.id===selected && item.purchasable);
  const [grams,setGrams]=useState<Record<string,number>>({});
  const step=variant?.saleStepGrams||0;
  const weight=variant?(grams[variant.id]??step):0;
  const hasOffer = variants.some(item=>item.purchasable);

  useEffect(()=>{
    window.dispatchEvent(new CustomEvent("product-variant-change",{detail:{variantId:selected,attributes:choices}}));
  },[selected,choices]);

  return <div className="variant-purchase">
    {useAxes && axes.map((axis,index) => {
      const prefix = Object.fromEntries(axes.slice(0,index).filter(key => choices[key]).map(key => [key,choices[key]]));
      const options = Array.from(new Set(matches(prefix).map(item => item.attributes[axis])));
      return <label key={axis}>{axis} <select value={choices[axis] ?? ""} disabled={Object.keys(prefix).length < index}
        onChange={event => choose(index,event.target.value)}>
        <option value="">انتخاب کنید</option>{options.map(value => <option key={value}>{value}</option>)}
      </select></label>;
    })}
    {(!useAxes || visible.length === 1 || axes.every(axis => choices[axis])) && <fieldset><legend>تنوع، قیمت و موجودی</legend>{visible.map(item=>{
      const options = Object.entries(item.attributes ?? {}).map(([name,value])=>`${name}: ${value}`);
      const price = item.price?.amount ?? 0;
      const regular = item.regularPrice?.amount ?? 0;
      return <label key={item.id} className={selected===item.id?"selected":""} data-unavailable={!item.purchasable}>
        <input type="radio" name="variant" value={item.id} disabled={!item.purchasable}
          checked={selected===item.id} onChange={()=>setSelected(item.id)}/>
        <span>{options.join(" / ") || item.title}{item.saleStepGrams? ` · ${item.saleStepGrams} گرم`:""}<small><bdi dir="ltr">{item.sku}</bdi></small></span>
        <span>{regular>price && price>0 && <del><Price amount={regular}/></del>}<b><Price amount={price}/></b>
          {!item.purchasable && <small>{item.availableUnits>0 ? "قیمت با استعلام" : "ناموجود"}</small>}
        </span>
      </label>;
    })}</fieldset>}
    {variant&&step>0&&<label>وزن سفارش (گرم)<input type="number" min={step} step={step} max={step*variant.availableUnits} value={weight} onChange={e=>setGrams({...grams,[variant.id]:Number(e.target.value)})}/><small>گام {step} گرم · هر کیلو <Price amount={(variant.price?.amount||0)*1000/step}/> · مبلغ <Price amount={(variant.price?.amount||0)*weight/step}/></small></label>}
    {hasOffer && (variant ? <AddToCart productId={product.id} variantId={variant.id} quantity={step?weight/step:1} invalid={!!step&&(weight<step||weight%step!==0||weight/step>Math.min(1000000,variant.availableUnits))}/> :
      <button className="buy-button" type="button" disabled>ابتدا تنوع را انتخاب کنید</button>)}
  </div>;
}
