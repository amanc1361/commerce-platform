"use client";
import {AdminDraftRecovery} from "./admin-draft-recovery";

import { useState, type FormEvent } from "react";
import {useNavigationGuard,useMayLeave} from "./admin-navigation-guard";
import { Link2 } from "lucide-react";
import { api } from "@/lib/api";
import { useAdminPermissions } from "./admin-shell";

export function ExternalCatalogKey() {
  const editable = useAdminPermissions().includes("settings.write");
  const [provider, setProvider] = useState("torob");
  const [sku, setSku] = useState("");
  const [key, setKey] = useState("");
  const [loaded, setLoaded] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message,setMessage]=useState("");
  const [savedKey,setSavedKey]=useState("");
  const dirty=loaded&&editable&&key!==savedKey;
  useNavigationGuard(dirty,busy);
  const mayLeave=useMayLeave();
  function changeTarget(update:()=>void){
    if(!mayLeave())return;
    update();setLoaded(false);setKey("");setSavedKey("");setMessage("");
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    if(busy||loaded&&editable&&!dirty)return;
    const saving = loaded && editable;
    setBusy(true);
    setMessage("");
    try {
      const result = await api<{external_id: string}>(`/admin/settings/external-keys/${provider}?sku=${encodeURIComponent(sku.trim())}`,
        saving ? {method:"PUT", body:JSON.stringify({external_id:key})} : {});
      setKey(result.external_id);
      setSavedKey(result.external_id);
      setLoaded(true);
      setMessage(saving ? "تطبیق شناسه به‌روز شد." : result.external_id ? "شناسه ثبت‌شده بازیابی شد." : "برای این تنوع شناسه‌ای ثبت نشده است.");
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "دریافت یا ذخیره شناسه انجام نشد.");
    } finally {
      setBusy(false);
    }
  }

  return <form className="integration-card operator-mapping" onSubmit={submit}><AdminDraftRecovery id="external-mapping:editor" label="اتصال کد کالا" value={{provider,sku,key,savedKey,loaded}} baseline={savedKey} dirty={dirty} enabled={editable} busy={busy} restore={v=>{setProvider(v.provider);setSku(v.sku);setKey(v.key);setSavedKey(v.savedKey);setLoaded(v.loaded)}}/>
    <header><span><Link2 aria-hidden="true"/></span><div><p>کاتالوگ فروشگاه</p><h3>تطبیق شناسه با سامانه‌های بیرونی</h3></div></header>
    <fieldset disabled={busy}>
      <label>سامانه<select value={provider} onChange={e=>changeTarget(()=>setProvider(e.target.value))}>
        <option value="torob">ترب</option><option value="basalam">باسلام</option><option value="almaz">الماز</option><option value="accounting">حسابداری</option>
      </select></label>
      <label>شناسه تنوع فروشگاه<input required dir="ltr" value={sku} onChange={e=>changeTarget(()=>setSku(e.target.value))} placeholder="SKU"/></label>
      {loaded && <label>شناسه در سامانه بیرونی{provider==="basalam"&&<small>برای تنوع: product_id:variation_id و برای محصول ساده: product_id</small>}<input readOnly={!editable} dir="ltr" maxLength={200} value={key} onChange={e=>setKey(e.target.value)}/></label>}
    </fieldset>
    <footer><p role="status">{message || (loaded && editable ? "برای حذف تطبیق، شناسه بیرونی را خالی و ذخیره کنید." : "تنوع کالا را با SKU پیدا کنید.")}</p><button disabled={busy||loaded&&editable&&!dirty}>{busy ? "در حال انجام…" : loaded && editable ? "ذخیره تطبیق" : "یافتن شناسه"}</button></footer>
  </form>;
}
