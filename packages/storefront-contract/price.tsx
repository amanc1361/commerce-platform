import {priceCopy,priceParts,type PriceUnit} from "./money";

export type PriceProps={amount:number|null|undefined;unit?:PriceUnit;allowZero?:boolean;allowNegative?:boolean;size?:"default"|"large";className?:string};

/** Shared by server-rendered catalog and interactive cart/account controls. */
export function Price({amount,unit="IRR",allowZero=false,allowNegative=false,size="default",className=""}:PriceProps){
  const parts=priceParts(amount,unit,allowZero,allowNegative);
  return <span className={`commerce-price ${className}`.trim()} data-size={size} data-unavailable={!parts||undefined}>
    {parts?<><bdi className="commerce-price-number" dir="ltr">{parts.number}</bdi>{" "}<span className="commerce-price-unit">{parts.unit}</span></>:priceCopy.unavailable}
  </span>;
}
