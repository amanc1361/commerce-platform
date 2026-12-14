import {toLatinDigits} from "./format";

export function parseCatalogNumber(value: string, factor = 1) {
  const clean = toLatinDigits(value.trim());
  if (!/^(?:\d+|\d{1,3}(?:[,٬]\d{3})+)$/.test(clean)) return null;
  const amount = Number(clean.replace(/[,٬]/g, "")) * factor;
  return Number.isSafeInteger(amount) ? amount : null;
}

// Keep the last rial even when a price was imported in a different unit.
export function parseToman(value: string) {
  const parts = toLatinDigits(value.trim()).split(/[.٫]/);
  if (parts.length > 2 || (parts.length === 2 && !/^\d$/.test(parts[1]))) return null;
  const whole = parseCatalogNumber(parts[0],10);
  if (whole === null) return null;
  const rial = whole + Number(parts[1] ?? 0);
  return Number.isSafeInteger(rial) ? rial : null;
}

export {displayToman} from "./format";

// A keystroke can leave the old thousands separators in the wrong position.
// Keep pasted separators intact so malformed amounts still fail validation.
export function editToman(previous:string, next:string, input:InputEvent) {
  if (!previous.includes("٬") || parseToman(previous)===null) return next;
  if (input.inputType?.startsWith("delete") ||
      (input.inputType==="insertText" && /^[0-9۰-۹٠-٩.٫]$/.test(input.data??""))) {
    return next.replaceAll("٬","");
  }
  return next;
}
