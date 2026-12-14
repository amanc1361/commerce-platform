import {useEffect,useState} from "react";
import {api} from "@/lib/api";
import {useAdminPermissions} from "./admin-shell";

export function AdminSettingsLastChange({section}:{section:"store"|"services"}) {
  const canRead=useAdminPermissions().includes("settings.read");
  const [change,setChange]=useState<{actor:string;changed_at:string}|null>();
  useEffect(()=>{
    if (!canRead) return;
    const controller=new AbortController();
    void api<{actor:string;changed_at:string}|null>(`/admin/settings/last-change/${section}`,{signal:controller.signal})
      .then(setChange).catch(()=>{});
    return ()=>controller.abort();
  },[canRead,section]);
  if (!canRead || !change?.changed_at) return null;
  const date=new Date(change.changed_at);
  if (!Number.isFinite(date.getTime())) return null;
  return <p>آخرین تغییر ثبت‌شده: {change.actor||"کاربر نامشخص"} · <time dateTime={change.changed_at}>{date.toLocaleString("fa-IR",{timeZone:"Asia/Tehran"})}</time></p>;
}
