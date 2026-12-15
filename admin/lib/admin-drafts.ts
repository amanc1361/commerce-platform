// Browser drafts never submit an operation. Keys isolate accounts and entities.
export type AdminDraft<T> = {value:T; baseline:string; revision:string; expires:number};
export class DraftConflict extends Error {}
export function draftTransaction<T>(owner:string,id:string,work:(store:IDBObjectStore,key:string,done:(value:T)=>void)=>void){
 return new Promise<T>((resolve,reject)=>{
  const request=indexedDB.open("commerce-admin-drafts",1);
  request.onupgradeneeded=()=>request.result.createObjectStore("drafts");
  request.onerror=()=>reject(request.error);
  request.onblocked=()=>reject(new Error("ذخیره‌سازی در پنجره دیگری باز است."));
  request.onsuccess=()=>{
   const db=request.result;
   try{
    const tx=db.transaction("drafts","readwrite");let result:T;
    tx.oncomplete=()=>{db.close();resolve(result)};
    tx.onabort=()=>{db.close();reject(tx.error??new DraftConflict())};
    work(tx.objectStore("drafts"),JSON.stringify([owner,id]),value=>{result=value});
   }catch(error){db.close();reject(error)}
  };
 });
}
export function readAdminDraft<T>(owner:string,id:string){
 return draftTransaction<AdminDraft<T>|undefined>(owner,id,(store,key,done)=>{
  const cleanup=store.openCursor();
  cleanup.onsuccess=()=>{const cursor=cleanup.result;if(!cursor)return;if(cursor.value.expires<=Date.now())cursor.delete();cursor.continue()};
  const request=store.get(key);
  request.onsuccess=()=>{
   const row=request.result as AdminDraft<T>|undefined;
   if(row&&row.expires<=Date.now()){store.delete(key);done(undefined)}else done(row);
  };
 });
}
export function writeAdminDraft<T>(owner:string,id:string,previous:string|undefined,value?:T,baseline=""){
 return draftTransaction<AdminDraft<T>|undefined>(owner,id,(store,key,done)=>{
  const request=store.get(key);
  request.onsuccess=()=>{
   const row=request.result as AdminDraft<T>|undefined;
   if(row?.revision!==previous){store.transaction.abort();return}
   if(value===undefined){store.delete(key);done(undefined);return}
   const next={value,baseline,revision:crypto.randomUUID(),expires:Date.now()+86400000};
   store.put(next,key);done(next);
  };
 });
}
export function draftFingerprint(value:unknown){
 return JSON.stringify(value,(_key,item)=>typeof File!=="undefined"&&item instanceof File?{file:item.name,size:item.size,modified:item.lastModified,type:item.type}:item)??"";
}
