import { ArrowRight } from "lucide-react";
import type { ReactNode } from "react";

type Props = {
  title: string; state: string; form: string; dirty: boolean; busy: boolean;
  back: () => void; discard: () => void; actions?: ReactNode;
};

export function ProductPageHeader({ title, state, form, dirty, busy, back, discard, actions }: Props) {
  return <>
    <header className="product-page-heading">
      <button type="button" onClick={back} disabled={busy} aria-label="بازگشت به محصولات"><ArrowRight size={18}/></button>
      <h1>{title}</h1>
      <span className="product-state" data-state={state}>{state === "active" ? "فعال" : state === "archived" ? "بایگانی" : "پیش‌نویس"}</span>
      {actions}
    </header>
    {dirty && <div className="product-save-bar">
      <strong>تغییرات ذخیره‌نشده</strong>
      <button type="button" onClick={discard} disabled={busy}>لغو تغییرات</button>
      <button className="product-save" form={form} disabled={busy}>ذخیره</button>
    </div>}
  </>;
}
