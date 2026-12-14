"use client";

import Link from "next/link";
import {useGuardedNavigation} from "./admin-navigation-guard";

export type StockMode={weighted?:boolean;tracking_mode?:string};

export function managedStock(item?:StockMode){
  return !!item?.weighted||!!item?.tracking_mode&&item.tracking_mode!=="none";
}

export function ManagedStock({item}:{item:StockMode & {id:string;sku:string;on_hand:number}}){
  const guard=useGuardedNavigation();
  const label=item.weighted?"مدیریت وزن مخزن":item.tracking_mode==="serial"?"مدیریت سریال‌ها":"مدیریت محموله‌ها";
  const params=new URLSearchParams({q:item.sku,variant:item.id});
  return <div className="managed-stock">
    <span>{item.on_hand.toLocaleString("fa-IR")} {item.weighted?"بسته":"عدد"}</span>
    <Link href={"/admin/inventory?"+params} onNavigate={guard}>{label}</Link>
  </div>;
}
