export const faNumber = new Intl.NumberFormat("fa-IR");
export function displayToman(rial:number) {
  if(!Number.isSafeInteger(rial))return "—";
  const amount=BigInt(Math.abs(rial));
  const fraction=amount%10n;
  return (rial<0?"−":"")+(amount/10n).toLocaleString("fa-IR")+(fraction?"٫"+fraction.toLocaleString("fa-IR"):"");
}

export function formatToman(rial:number|null|undefined){
  return rial==null||!Number.isSafeInteger(rial)?"—":displayToman(rial)+" تومان";
}

export function formatPrice(value:number|null|undefined){
  return value==null||value<=0?"قیمت ثبت نشده":formatToman(value);
}

export function toLatinDigits(value: string) {
  const persian = "۰۱۲۳۴۵۶۷۸۹";
  const arabic = "٠١٢٣٤٥٦٧٨٩";
  return value.replace(/[۰-۹٠-٩]/g, (digit) => {
    const persianIndex = persian.indexOf(digit);
    return String(persianIndex >= 0 ? persianIndex : arabic.indexOf(digit));
  });
}
