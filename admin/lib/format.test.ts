import {displayToman,parseToman} from "./catalog-money";
import { describe, expect, it } from "vitest";
import { formatPrice, formatToman, toLatinDigits } from "./format";

describe("قالب‌بندی ایرانی", () => {
  it("رقم‌های فارسی و عربی را برای اعتبارسنجی نرمال می‌کند", () => {
    expect(toLatinDigits("۰۹۱۲۳۴۵۶۷۸۹")).toBe("09123456789");
    expect(toLatinDigits("٠٩١٢٣٤٥٦٧٨٩")).toBe("09123456789");
  });

  it("مبلغ ریالی را بدون گرد کردن به تومان نمایش می‌دهد", () => {
    expect(formatPrice(68000000)).toBe("۶٬۸۰۰٬۰۰۰ تومان");
    expect(formatToman(-19)).toBe("−۱٫۹ تومان");
    expect(formatToman(0)).toBe("۰ تومان");
    expect(formatToman(1)).toBe("۰٫۱ تومان");
    expect(formatPrice(null)).toBe("قیمت ثبت نشده");
  });
});


describe("ورود مبلغ",()=>{
  it("یک ریال را حتی در سقف عدد صحیح امن حفظ می‌کند",()=>{
    for(const amount of [0,1,10,101,1234567,Number.MAX_SAFE_INTEGER]){
      expect(parseToman(displayToman(amount))).toBe(amount);
    }
  });
  it("گروه‌بندی نادرست، اعشار اضافی و سرریز را رد می‌کند",()=>{
    for(const raw of ["۱۲٬۳","1.01","۳٫","-1","1e5","900719925474099.2"]){
      expect(parseToman(raw)).toBeNull();
    }
  });
});
