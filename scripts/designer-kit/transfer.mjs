import {definitions,validateManifest,validateDocument} from "@commerce/next-storefront/theme-tools";

const fieldNames={title:"عنوان",text:"متن",image:"تصویر",href:"نشانی پیوند",label:"متن دکمه",category:"دسته‌بندی",limit:"تعداد محصول"};
const live=value=>typeof value==="string"&&value.startsWith("{{");
const pair=(id,key)=>id+"/"+key;
const family=type=>type==="textarea"?"text":type;
const blockNames={faq:"پرسش‌های متداول",features:"مزایا"};
function repeated(section,def){
  const label=def.label||blockNames[section.type]||section.type;
  return {id:"blocks:"+section.id,section:section.id,key:section.type,type:def.block_images?"slides":"blocks",label,
    name:"فهرست "+label+" ("+section.id+")"};
}
const unique=list=>list.length===1?list[0]:undefined;

// Work with schema and defaults only. No imports from the selected project.
export function transferPlan({previous,manifest,document,kind,mapping={},choices}){
  validateManifest(previous.manifest);
  validateDocument(previous.document,kind,previous.manifest);
  const old=definitions(previous.manifest),next=definitions(manifest);
  const targets=[],rows=[],taken=new Set(),mapped=structuredClone(mapping);
  const fieldMap=mapped.field_map??[],sectionMap=new Map(Object.entries(mapped.section_map??{}));
  const explicit=new Map();
  for(const entry of fieldMap){
    const from=pair(entry.from_section,entry.from_field),to=pair(entry.to_section,entry.to_field);
    explicit.set(from,to);
    taken.add(to);
  }
  function descriptor(section,field,def){
    const key=field.key;
    const label=field.label||(Object.hasOwn(fieldNames,key)?fieldNames[key]:key);
    return {id:pair(section.id,key),section:section.id,key,type:family(field.type),label,
      name:(def.label||section.id)+" · "+label+" ("+section.id+"."+key+")"};
  }
  for(const section of document.sections){
    const def=next.get(section.type);
    for(const field of def.fields){
      if(!live(section.settings[field.key]))targets.push(descriptor(section,field,def));
    }
  }
  for(const section of document.sections){
    const def=next.get(section.type);
    if(def.blocks)targets.push(repeated(section,def));
  }
  for(const id of sectionMap.values())taken.add("blocks:"+id);
  const byID=new Map(targets.map(t=>[t.id,t]));
  let retained=0;
  const copied=structuredClone(document);
  const simulated=new Map(copied.sections.map(s=>[s.id,s]));
  function assign(row,to){
    const dest=byID.get(to);
    if(!dest||dest.type!==row.type)throw Error("مقصد ناسازگار یا متصل به دادهٔ زنده است. "+row.name);
    if(row.type==="blocks"||row.type==="slides"){
      if(taken.has(to)&&sectionMap.get(row.section)!==dest.section)throw Error("این فهرست قبلاً انتخاب شده است. "+dest.name);
      taken.add(to);
      simulated.get(dest.section).blocks=structuredClone(row.value);
      return;
    }
    if(taken.has(to)&&explicit.get(row.id)!==to)throw Error("مقصد تکراری است. "+dest.name);
    taken.add(to);
    if(row.value!==undefined)Object.defineProperty(simulated.get(dest.section).settings,dest.key,{value:row.value,enumerable:true,writable:true,configurable:true});
  }
  for(const section of previous.document.sections){
    const def=old.get(section.type);
    const related=document.sections.find(t=>sectionMap.has(section.id)?t.id===sectionMap.get(section.id):t.id===section.id&&t.type===section.type);
    if(def.blocks){
      const row={...repeated(section,def),value:section.blocks||[]};
      if(related){
        assign(row,"blocks:"+related.id);
        retained++;
      }else rows.push(row);
    }
    for(const field of def.fields){
      const value=section.settings[field.key];
      if(live(value))continue;
      const row={...descriptor(section,field,def),value};
      const direct=related&&pair(related.id,field.key);
      if(explicit.has(row.id)){
        assign(row,explicit.get(row.id));retained++;continue;
      }
      if(direct&&byID.get(direct)?.type===row.type&&!taken.has(direct)){
        assign(row,direct);retained++;continue;
      }
      rows.push(row);
    }
  }
  const free=targets.filter(t=>!taken.has(t.id));
  const proposed=new Map();
  for(const row of rows){
    const eligible=free.filter(t=>t.type===row.type);
    const same=eligible.filter(t=>t.section===row.section);
    const match=unique(same.filter(t=>t.key===row.key))||unique(same.filter(t=>t.label===row.label))||
      unique(eligible.filter(t=>t.label===row.label))||unique(eligible.filter(t=>t.key===row.key))||unique(eligible);
    if(match){
      row.suggest=match.id;
      proposed.set(match.id,(proposed.get(match.id)||0)+1);
    }
  }
  if(choices===undefined){
    return {retained,targets:free,rows:rows.map(({value,...row})=>({...row,
      suggest:proposed.get(row.suggest)===1?row.suggest:""}))};
  }
  if(!Array.isArray(choices)||!rows.length||choices.length!==rows.length)throw Error("فهرست مقصدها کامل نیست.");
  for(const [index,row] of rows.entries()){
    const choice=choices[index];
    if(choice?.from!==row.id||!choice.to)throw Error("مقصد این مقدار را انتخاب کنید. "+row.name);
    assign(row,choice.to);
    const dest=byID.get(choice.to);
    if(row.type==="blocks"||row.type==="slides"){
      sectionMap.set(row.section,dest.section);
      continue;
    }
    fieldMap.push({from_section:row.section,from_field:row.key,to_section:dest.section,to_field:dest.key});
  }
  validateDocument(copied,kind,manifest);
  if(sectionMap.size)mapped.section_map=Object.fromEntries(sectionMap);
  if(fieldMap.length)mapped.field_map=fieldMap;
  return mapped;
}
