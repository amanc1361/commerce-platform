import { describe, expect, it } from "vitest";
import { formatPrice, toLatinDigits } from "./format";

describe("قالب‌بندی ایرانی", () => {
  it("رقم‌های فارسی و عربی را برای اعتبارسنجی نرمال می‌کند", () => {
    expect(toLatinDigits("۰۹۱۲۳۴۵۶۷۸۹")).toBe("09123456789");
    expect(toLatinDigits("٠٩١٢٣٤٥٦٧٨٩")).toBe("09123456789");
  });

  it("قیمت را مطابق قرارداد پایگاه داده به ریال نمایش می‌دهد", () => {
    expect(formatPrice(68000000)).toContain("ریال");
    expect(formatPrice(null)).toBe("قیمت ثبت نشده");
  });
});
