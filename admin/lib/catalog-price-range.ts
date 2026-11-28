import {toLatinDigits} from "./format";

export function catalogPriceRange(min: string, max: string) {
  const normalize = (value: string) => toLatinDigits(value.trim()).replace(/[,٬]/g, "");
  const minPrice = normalize(min);
  const maxPrice = normalize(max);
  const validBound = (value: string) => value === "" || (/^\d+$/.test(value) && Number.isSafeInteger(Number(value)));
  const valid = validBound(minPrice) && validBound(maxPrice) &&
    (!minPrice || !maxPrice || Number(minPrice) <= Number(maxPrice));
  return {minPrice, maxPrice, valid};
}
