export const statusNames={convertible:"قابل تبدیل",connected:"متصل به همین کیت",included:"همراه بخش اصلی",manual:"بررسی دستی",other:"بدون بخش نمایشی"};

export function assetPath(value,directory,html,has){
  try{
    const path=decodeURIComponent(value.split(/[?#]/)[0]);
    if(!path||/^\/\//.test(path)||/[:\\]/.test(path))return;
    if(path.startsWith("/")){
      if(path.split("/").includes(".."))return;
      return html&&!has("public"+path)?path.slice(1):"public"+path;
    }
    const parts=[];
    for(const segment of (directory+path).split("/")){
      if(!segment||segment===".")continue;
      if(segment===".."){
        if(!parts.length)return;
        parts.pop();
      }else parts.push(segment);
    }
    return parts.join("/");
  }catch{return}
}

export function projectReport(items,has){
  const parents=new Map(),counts=Object.fromEntries(Object.keys(statusNames).map(key=>[key,0]));
  for(const item of items){
    const dir=item.name.slice(0,item.name.lastIndexOf("/")+1);
    for(const dep of item.dependencies??[]){
      const path=dir+dep;
      if(!parents.has(path))parents.set(path,new Set());
      parents.get(path).add(item.name);
    }
  }
  let missing=0;
  const files=items.map(({name,status,count,images,dependencies,photos,reason})=>{
    if(parents.has(name)&&status==="manual"){
      status="included";
      reason="همراه "+[...parents.get(name)].join("، ")+" بررسی شد. بخش اصلی را انتخاب کنید.";
    }
    counts[status]++;
    const directory=name.slice(0,name.lastIndexOf("/")+1);
    const unavailable=[...new Set((photos??[]).filter(value=>value&&!/^(?:https?:|\/\/|\{\{)/i.test(value))
      .map(value=>assetPath(value,directory,/\.html?$/i.test(name),has))
      .filter(path=>!path||!has(path)).map(path=>path||"مسیر نامعتبر"))];
    missing+=unavailable.length;
    return {name,status,count,images,dependencies,reason,unavailable};
  });
  const summary=Object.entries(counts).filter(([,n])=>n).map(([key,n])=>n.toLocaleString("fa-IR")+" "+statusNames[key]);
  if(missing)summary.push(missing.toLocaleString("fa-IR")+" مسیر عکس محلی در دسترس نیست");
  return {summary:summary.join(" · "),counts,files};
}
