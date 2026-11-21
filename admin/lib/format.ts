export const faNumber = new Intl.NumberFormat("fa-IR");
export const faMoney = new Intl.NumberFormat("fa-IR", { maximumFractionDigits: 0 });

export function formatRial(value:number){return `${faMoney.format(value)} ریال`}

export function formatPrice(value: number | null | undefined) {
  return value == null || value <= 0
    ? "قیمت ثبت نشده"
    : `${faMoney.format(value)} ریال`;
}

export function toLatinDigits(value: string) {
  const persian = "۰۱۲۳۴۵۶۷۸۹";
  const arabic = "٠١٢٣٤٥٦٧٨٩";
  return value.replace(/[۰-۹٠-٩]/g, (digit) => {
    const persianIndex = persian.indexOf(digit);
    return String(persianIndex >= 0 ? persianIndex : arabic.indexOf(digit));
  });
}
