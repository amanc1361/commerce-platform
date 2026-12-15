import type {MatrixDraft} from "@/components/admin-variant-matrix";
import {productAccount} from "./product-recovery";

export type FormValues={
 kind?:"physical"|"digital"|"service";
  name:string;slug:string;slugEdited:boolean;sku:string;model:string;brandId:string;
  category:string;draftFields:Record<string,Record<string,string>>;
  seoTitle:string;seoDescription:string;description:string;
  fields:Record<string,string>;gallery:File[];
  configureVariants:boolean;variantPrice?:number;matrix?:MatrixDraft;
};
export type FormSummary={id:string;owner:string;name:string;expires:number;version:number;sending:boolean};
export type LocalForm={summary:FormSummary;values:FormValues};
export class FormConflict extends Error{
  constructor(){super("این فرم در صفحهٔ دیگری تغییر کرده یا حذف شده است. از فهرست محصولات، آخرین نسخه را باز کنید.")}
}

// Keep file blobs out of the list query. Update both stores in one transaction.
function transaction<T>(work:(summaries:IDBObjectStore,forms:IDBObjectStore,done:(result:T)=>void)=>void){
  return new Promise<T>((resolve,reject)=>{
    const open=indexedDB.open("commerce-product-forms",1);
    open.onupgradeneeded=()=>{
      open.result.createObjectStore("summaries");
      open.result.createObjectStore("forms");
    };
    open.onerror=()=>reject(open.error);
    open.onsuccess=()=>{
      const db=open.result;
      try{
        const tx=db.transaction(["summaries","forms"],"readwrite");
        let result:T;
        tx.oncomplete=()=>resolve(result);
        tx.onabort=()=>reject(tx.error??new FormConflict());
        work(tx.objectStore("summaries"),tx.objectStore("forms"),value=>{result=value});
      }catch(error){reject(error)}
      finally{db.close()}
    };
  });
}
function key(summary:FormSummary){return [summary.owner,summary.id]}
export async function listForms(){
  const rows=await transaction<FormSummary[]>((summaries,forms,done)=>{
    const request=summaries.getAll();
    request.onsuccess=()=>{
      const live:FormSummary[]=[];
      for(const row of request.result){
        if(row.expires>Date.now())live.push(row);
        else{summaries.delete(key(row));forms.delete(key(row))}
      }
      done(live);
    };
  });
  if(!rows.length)return [];
  const owner=await productAccount();
  return rows.filter(item=>item.owner===owner).sort((a,b)=>b.expires-a.expires);
}
export async function readForm(summary:FormSummary){
  if(await productAccount()!==summary.owner)throw new FormConflict();
  return transaction<LocalForm>((summaries,forms,done)=>{
    const current=summaries.get(key(summary));
    current.onsuccess=()=>{
      if(current.result?.version!==summary.version||summary.expires<=Date.now()){
        summaries.transaction.abort();return;
      }
      const request=forms.get(key(summary));
      request.onsuccess=()=>done({summary,values:request.result});
    };
  });
}
export function changeForm(previous:FormSummary,values?:FormValues,sending=false,metadataOnly=false){
  return transaction<FormSummary>((summaries,forms,done)=>{
    const id=key(previous);
    const current=summaries.get(id);
    current.onsuccess=()=>{
      if((current.result?.version??0)!==previous.version){
        summaries.transaction.abort();return;
      }
      if(!values){
        summaries.delete(id);forms.delete(id);done(previous);return;
      }
      const next={...previous,name:metadataOnly?previous.name:values.name,expires:Date.now()+86400000,version:previous.version+1,sending};
      summaries.put(next,id);
      if(!metadataOnly)forms.put(values,id);
      done(next);
    };
  });
}
