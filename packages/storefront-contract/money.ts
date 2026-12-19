export type PriceUnit = "IRR" | "IRT";
export const priceCopy = {
  IRR: "ریال", IRT: "تومان", unavailable: "قیمت ثبت نشده",
};
const rialDigits = new Intl.NumberFormat("fa-IR", {useGrouping:true, maximumFractionDigits:0});
const tomanDigits = new Intl.NumberFormat("fa-IR", {useGrouping:true, maximumFractionDigits:1});

/** Amounts always enter in rial. Conversion belongs only at the display boundary. */
export function priceParts(amount:number|null|undefined, unit:PriceUnit="IRR", allowZero=false, allowNegative=false) {
  if(typeof amount!=="number"||!Number.isFinite(amount)||(!allowNegative&&amount<0)||(!allowZero&&amount===0))return null;
  return {number:unit==="IRT"?tomanDigits.format(amount/10):rialDigits.format(amount), unit:priceCopy[unit]};
}
export function formatMoney(amount:number|null|undefined, unit:PriceUnit="IRR", allowZero=false, allowNegative=false) {
  const parts=priceParts(amount,unit,allowZero,allowNegative);
  return parts?`${parts.number} ${parts.unit}`:priceCopy.unavailable;
}
