import {spawn} from "node:child_process";
import {createRequire} from "node:module";
import net from "node:net";
import {once} from "node:events";
import {setTimeout as delay} from "node:timers/promises";

// Start only on explicit request, from the trusted kit, never from a scanned folder.
export async function designPreview(){
  const local=net.createServer();
  local.listen(0,"127.0.0.1");
  await once(local,"listening");
  const port=local.address().port;
  await new Promise(resolve=>local.close(resolve));
  const origin="http://127.0.0.1:"+port;
  let child;
  async function ready(){
    for(let n=0;n<40;n++){
      if(!child||child.exitCode!==null||child.signalCode)break;
      try{
        const res=await fetch(origin+"/assets/commerce-mark.svg",{signal:AbortSignal.timeout(1500)});
        if(res.ok)return;
      }catch{}
      await delay(250);
    }
    throw Error("فروشگاه محلی آماده نشد. اگر npm run dev فعال است آن را ببندید و دوباره تلاش کنید.");
  }
  return {
    origin,
    start(parent){
      child=spawn(process.execPath,[createRequire(import.meta.url).resolve("next/dist/bin/next"),"dev","--webpack","-p",String(port),"-H","127.0.0.1"],{
        stdio:"inherit",env:{...process.env,PUBLIC_URL:origin,COMMERCE_DESIGN_MODE:"1",COMMERCE_STUDIO_ORIGIN:parent,NEXT_TELEMETRY_DISABLED:"1"}
      });
      process.once("exit",()=>child.kill());
      for(const signal of ["SIGINT","SIGTERM"])process.once(signal,()=>process.exit(0));
    },
    async choices(kind){
      await ready();
      const route=kind==="product"?"/products?view=card&limit=24":kind==="category"?"/categories":null;
      if(!route)return [];
      try{
        const res=await fetch(origin+"/api/v1"+route,{signal:AbortSignal.timeout(12000),redirect:"error"});
        if(!res.ok)throw Error();
        const {data}=await res.json();
        return data.filter(item=>item&&typeof item.slug==="string"&&item.slug)
          .map(({name,slug})=>({name,slug}));
      }catch{throw Error("اطلاعات فروشگاه دریافت نشد. اتصال به API آزمایشی را بررسی کنید.")}
    }
  };
}
