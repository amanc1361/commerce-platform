import {formatMoney} from "@commerce/storefront-contract/money";
export const faNumber = new Intl.NumberFormat("fa-IR");
export const faMoney = new Intl.NumberFormat("fa-IR", {useGrouping:true, maximumFractionDigits:0});

export function formatRial(value:number){return formatMoney(value,"IRR",true,true)}

export function formatPrice(value: number | null | undefined) {
  return formatMoney(value);
}

export function toLatinDigits(value: string) {
  const persian = "۰۱۲۳۴۵۶۷۸۹";
  const arabic = "٠١٢٣٤٥٦٧٨٩";
  return value.replace(/[۰-۹٠-٩]/g, (digit) => {
    const persianIndex = persian.indexOf(digit);
    return String(persianIndex >= 0 ? persianIndex : arabic.indexOf(digit));
  });
}
