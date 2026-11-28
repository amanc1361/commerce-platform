"use client";

import { useId, useState } from "react";
import { toLatinDigits } from "@/lib/format";

const moneyFormatter = new Intl.NumberFormat("fa-IR", { maximumFractionDigits: 0 });

function normalizeMoney(value: string) {
  return toLatinDigits(value).replace(/[^0-9]/g, "").replace(/^0+(?=\d)/, "");
}

export function AdminMoneyInput({
  name,
  defaultValue,
  required = false,
  placeholder = "۰",
  onValueChange,
}: {
  name: string;
  defaultValue?: number | null;
  required?: boolean;
  placeholder?: string;
  onValueChange?: (value: string) => void;
}) {
  const id = useId();
  const [raw, setRaw] = useState(defaultValue == null ? "" : String(defaultValue));
  const amount = raw ? Number(raw) : 0;

  return <div className="admin-money-input">
    <input type="hidden" name={name} value={raw}/>
    <div className="admin-money-control" data-filled={Boolean(raw)}>
      <input
        id={id}
        type="text"
        inputMode="numeric"
        autoComplete="off"
        dir="ltr"
        value={raw ? moneyFormatter.format(amount) : ""}
        placeholder={placeholder}
        aria-label="مبلغ به ریال"
        aria-required={required}
        onChange={event => { const value = normalizeMoney(event.target.value); setRaw(value); onValueChange?.(value); }}
      />
      <span>ریال</span>
    </div>
    <small>{raw ? `معادل ${moneyFormatter.format(Math.floor(amount / 10))} تومان` : required ? "وارد کردن مبلغ الزامی است" : "اختیاری"}</small>
  </div>;
}
