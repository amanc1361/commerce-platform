import {migratePage,liveSource} from "./migrate-page.mjs";
import {definitions,validateManifest,validateDocument} from "@commerce/next-storefront/theme-tools";

const fieldNames={title:"عنوان",text:"متن",image:"تصویر",href:"نشانی پیوند",label:"متن دکمه",category:"دسته‌بندی",limit:"تعداد محصول"};
const live=liveSource;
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
  validateManifest(manifest);validateDocument(document,kind,manifest);
  validateManifest(previous.manifest);
  validateDocument(previous.document,kind,previous.manifest);
  const old=definitions(previous.manifest),next=definitions(manifest);
  const targets=[],rows=[],taken=new Set(),mapped=structuredClone(mapping);
  const fieldMap=mapped.field_map??[],sectionMap=new Map(Object.entries(mapped.section_map??{}));
  const explicit=new Map(),itemMappings=new Map();
  for(const entry of fieldMap){
    const from=pair(entry.from_section,entry.from_field),to=pair(entry.to_section,entry.to_field);
    explicit.set(from,to);if(entry.item_map)itemMappings.set(from,entry.item_map);
    taken.add(to);
  }
  function descriptor(section,field,def){
    const key=field.key;
    const label=field.label||(Object.hasOwn(fieldNames,key)?fieldNames[key]:key);
    return {id:pair(section.id,key),section:section.id,key,type:family(field.type),label,...(field.type==='list'?{item_fields:field.item_fields}:{}),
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
  for(const section of document.sections)targets.push({id:'visibility:'+section.id,section:section.id,key:section.type,type:'visibility',label:'وضعیت نمایش',name:'وضعیت نمایش · '+section.id});
  for(const id of sectionMap.values())taken.add("blocks:"+id);
  const byID=new Map(targets.map(t=>[t.id,t]));
  let retained=0;
  const copied=structuredClone(document);
  const simulated=new Map(copied.sections.map(s=>[s.id,s]));
  function assign(row,to,itemMap=itemMappings.get(row.id)??{}){
    const dest=byID.get(to);
    if(!dest||dest.type!==row.type)throw Error("مقصد ناسازگار یا متصل به دادهٔ زنده است. "+row.name);
    if(row.type==='visibility'){
      if(taken.has(to)&&sectionMap.get(row.section)!==dest.section)throw Error('مقصد وضعیت نمایش تکراری است.');
      const existing=[...sectionMap].find(([source,target])=>target===dest.section&&source!==row.section);if(existing)throw Error('دو بخش به یک مقصد اشاره دارند.');
      taken.add(to);simulated.get(dest.section).hidden=row.value;return;
    }
    if(row.type==="blocks"||row.type==="slides"){
      if(taken.has(to)&&sectionMap.get(row.section)!==dest.section)throw Error("این فهرست قبلاً انتخاب شده است. "+dest.name);
      taken.add(to);
      simulated.get(dest.section).blocks=structuredClone(row.value);
      simulated.get(dest.section).hidden=!!previous.document.sections.find(section=>section.id===row.section)?.hidden;
      return;
    }
    if(taken.has(to)&&explicit.get(row.id)!==to)throw Error("مقصد تکراری است. "+dest.name);
    taken.add(to);
    if(row.value!==undefined){
      let value=row.value;
      if(row.type==='list'&&value!==''){
        const allowed=new Set(dest.item_fields.map(field=>field.key));
        if(!itemMap||typeof itemMap!=='object'||Array.isArray(itemMap)||Object.keys(itemMap).length>12)throw Error('نگاشت ستون‌های فهرست معتبر نیست.');
        const mapped=new Set();for(const [from,to]of Object.entries(itemMap)){if(from==='id'||!row.item_fields.some(field=>field.key===from)||!allowed.has(to)||mapped.has(to))throw Error('نگاشت ستون فهرست معتبر نیست.');mapped.add(to)}
        const rows=JSON.parse(value).map(item=>{const next={id:item.id},assigned=new Set();for(const [key,text]of Object.entries(item)){if(key==='id')continue;const destination=itemMap[key]??key;if(!allowed.has(destination)){if(text!=='')throw Error('ستون '+key+' در '+row.name+' مقصد ندارد.');continue}if(assigned.has(destination))throw Error('دو ستون به یک مقصد اشاره دارند.');assigned.add(destination);Object.defineProperty(next,destination,{value:text,enumerable:true,writable:true,configurable:true})}return next});
        value=JSON.stringify(rows);
      }
      Object.defineProperty(simulated.get(dest.section).settings,dest.key,{value,enumerable:true,writable:true,configurable:true});
    }
  }
  for(const section of previous.document.sections){
    const def=old.get(section.type);
    const related=document.sections.find(t=>sectionMap.has(section.id)?t.id===sectionMap.get(section.id):t.id===section.id&&t.type===section.type);
    if(related){
      const id='visibility:'+related.id;
      if(taken.has(id))throw Error('وضعیت دو بخش به یک مقصد اشاره دارد.');
      taken.add(id);simulated.get(related.id).hidden=!!section.hidden;
    }else if(section.hidden){rows.push({id:'visibility:'+section.id,section:section.id,key:section.type,type:'visibility',label:'وضعیت نمایش بخش پنهان',name:'حفظ بخش پنهان · '+section.id,value:true})}
    if(def.blocks&&(section.blocks?.length||related&&next.get(related.type)?.blocks)){
      const row={...repeated(section,def),value:section.blocks||[]};
      if(related){
        assign(row,"blocks:"+related.id);
        retained++;
      }else rows.push(row);
    }
    for(const field of def.fields){
      const value=section.settings[field.key];
      if(value===undefined||live(value))continue;
      const row={...descriptor(section,field,def),value};
      const direct=related&&pair(related.id,field.key);
      if(explicit.has(row.id)){
        assign(row,explicit.get(row.id));retained++;continue;
      }
      if(direct&&byID.get(direct)?.type===row.type&&!taken.has(direct)&&(row.type!=="list"||JSON.stringify(row.item_fields)===JSON.stringify(byID.get(direct).item_fields))){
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
    const issues=[];
    if(!rows.length){try{migratePage(previous.document,document,manifest,kind,mapped)}catch(error){issues.push(error.message)}}
    return {retained,issues,compatible:!rows.length&&!issues.length,targets:free,rows:rows.map(({value,...row})=>({...row,
      suggest:proposed.get(row.suggest)===1?row.suggest:""}))};
  }
  if(!Array.isArray(choices)||!rows.length||choices.length!==rows.length)throw Error("فهرست مقصدها کامل نیست.");
  for(const [index,row] of rows.entries()){
    const choice=choices[index];
    if(choice?.from!==row.id||!choice.to)throw Error("مقصد این مقدار را انتخاب کنید. "+row.name);
    assign(row,choice.to,choice.item_map??{});
    const dest=byID.get(choice.to);
    if(row.type==="blocks"||row.type==="slides"||row.type==="visibility"){
      sectionMap.set(row.section,dest.section);
      continue;
    }
    fieldMap.push({from_section:row.section,from_field:row.key,to_section:dest.section,to_field:dest.key,...(row.type==='list'&&Object.keys(choice.item_map??{}).length?{item_map:choice.item_map}:{})});
  }
  if(sectionMap.size)mapped.section_map=Object.fromEntries(sectionMap);
  if(fieldMap.length)mapped.field_map=fieldMap;
  migratePage(previous.document,document,manifest,kind,mapped);
  return mapped;
}
