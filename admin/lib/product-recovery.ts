import {api} from "./api";
import {uploadProductImage} from "./admin-media";
import type {Product} from "@/components/admin-catalog-manager";
import {photoUploadTask, type PhotoJob} from "@/components/variant-row-photos";

type Files = {gallery:File[]; photos:PhotoJob[]};
export type PendingProduct = {
  owner:string; id:string; name:string; expires:number;
  galleryDone:number; photosDone:number;
  seo:Product["seo"] | null;
  service:{warranty_provider:string;installation:string;box_contents:string;warranty_months:null} | null;
};
const stores=["tasks","files"];
function database<T>(action:(tasks:IDBObjectStore,files:IDBObjectStore)=>IDBRequest<T>):Promise<T>{
  return new Promise((resolve,reject)=>{
    const open=indexedDB.open("commerce-product-recovery",1);
    open.onupgradeneeded=()=>{for(const key of stores)open.result.createObjectStore(key)};
    open.onerror=()=>reject(open.error);
    open.onsuccess=()=>{
      const db=open.result;
      try {
        const tx=db.transaction(stores,"readwrite");
        tx.onabort=()=>reject(tx.error);
        const request=action(tx.objectStore("tasks"),tx.objectStore("files"));
        tx.oncomplete=()=>resolve(request.result);
      } catch(error){reject(error)}
      finally{db.close()}
    };
  });
}
function key(task:PendingProduct){return [task.owner,task.id]}
export async function removePending(task:PendingProduct){
  if(task.owner)await database((tasks,files)=>{files.delete(key(task));return tasks.delete(key(task))});
}
export async function productAccount(){
  const profile=await api<{id:string}>("/me",{cache:"no-store"});
  if(!profile?.id)throw new Error("حساب فروشنده شناسایی نشد.");
  return profile.id;
}
export async function pendingProducts(){
  const all:PendingProduct[]=await database(tasks=>tasks.getAll());
  const now=Date.now();
  for(const task of all)if(task.expires<=now)await removePending(task);
  if(!all.some(t=>t.expires>now))return [];
  const owner=await productAccount();
  return all.filter(t=>t.owner===owner&&t.expires>now);
}
export async function rememberProduct(task:PendingProduct,files:Files){
  if(!files.gallery.length&&!files.photos.length&&!task.seo&&!task.service)return;
  try {
    task.owner=await productAccount();
    await database((tasks,blobs)=>{
      blobs.put(files,key(task));
      return tasks.put(task,key(task));
    });
  }catch{task.owner=""} // Storage can be disabled or full. Keep in-page retry available.
}
async function checkpoint(task:PendingProduct){
  if(!task.owner)return;
  try {await database(tasks=>tasks.put(task,key(task)))}
  catch {await removePending(task).catch(()=>{});task.owner=""}
}

export async function completeProduct(task:PendingProduct,files:Files,status:(text:string)=>void){
  const path="/admin/products/"+task.id;
  while(task.galleryDone<files.gallery.length){
    const index=task.galleryDone;
    const file=files.gallery[index];
    status(`در حال بارگذاری تصویر ${index+1} از ${files.gallery.length}…`);
    try{await uploadProductImage(task.id,file,index,index===0)}
    catch(error){throw new Error(`تصویر «${file.name}» ثبت نشد. ${error instanceof Error?error.message:""}`)}
    task.galleryDone++;
    await checkpoint(task);
  }
  await photoUploadTask(task.id,files.photos.slice(task.photosDone),async()=>{
    task.photosDone++;
    await checkpoint(task);
  })();
  if(task.seo){
    await api(path+"/seo",{method:"PUT",body:JSON.stringify({...task.seo,revision:task.seo.revision??0})});
    task.seo=null;
    await checkpoint(task);
  }
  if(task.service){
    await api(path+"/service-info",{method:"PUT",body:JSON.stringify(task.service)});
    task.service=null;
    await checkpoint(task);
  }
  await removePending(task);
}

export async function resumeProduct(selected:PendingProduct,status:(text:string)=>void){
  if(await productAccount()!==selected.owner)throw new Error("حساب فروشنده تغییر کرده است.");
  const task:PendingProduct=await database(tasks=>tasks.get(key(selected)));
  if(!task||task.expires<=Date.now())throw new Error("این درخواست دیگر در دسترس نیست. فهرست را تازه کنید.");
  const files:Files=await database((_,blobs)=>blobs.get(key(task)));
  const current=await api<Product>("/admin/products/"+task.id,{cache:"no-store"});
  if(!files||current.id!==task.id||current.state!=="draft"||current.name.trim()!==task.name.trim()
    ||(current.media??[]).length!==task.galleryDone+task.photosDone
    ||(task.seo&&Object.values(current.seo??{}).some(Boolean))
    ||(task.service&&Object.values(current.service_info??{}).some(Boolean))){
    throw new Error("محصول تغییر کرده است. برای جلوگیری از بازنویسی، آن را در صفحهٔ ویرایش بررسی کنید.");
  }
  await completeProduct(task,files,status);
  Object.assign(selected,task);
}

export function withProductLock<T>(id:string,run:()=>Promise<T>){
  if(!navigator.locks)return run();
  return navigator.locks.request("product-save-"+id,{ifAvailable:true},lock=>{
    if(!lock)throw new Error("ذخیرهٔ این محصول در صفحهٔ دیگری در حال انجام است.");
    return run();
  });
}
