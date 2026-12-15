const generations=new WeakMap();
// DOM-only list editor. Values remain data and are never inserted as HTML.
export function renderListEditor(container,{field,raw,change,upload,fail}){
 const generation={};generations.set(container,generation);
 container.replaceChildren();container.removeAttribute('aria-busy');let rows;
 try{rows=raw?JSON.parse(raw):[];if(!Array.isArray(rows)||rows.some(row=>!row||typeof row.id!=='string'||Object.values(row).some(value=>typeof value!=='string')))throw Error()}
 catch{const note=document.createElement('p');note.textContent='فهرست قابل خواندن نیست؛ محتوای موجود بازنویسی نشد.';container.append(note);return}
 const fields=field.item_fields??[],min=Math.max(field.required?1:0,field.min??0),max=field.max??50;
 const commit=next=>{const value=JSON.stringify(next),sized=value.replace(/data:image\/(?:png|jpeg|webp);base64,[A-Za-z0-9+/=]+/g,'/pending-image.png');if([...sized].length>12000){fail('حجم فهرست بیش از حد مجاز است؛ متن یا تعداد موارد را کمتر کنید.');return}change(value)};
 const update=(index,key,value)=>commit(rows.map((row,i)=>i===index?{...row,[key]:value}:row));
 const count=document.createElement('p');count.textContent=rows.length.toLocaleString('fa-IR')+' مورد';container.append(count);
 rows.forEach((row,index)=>{
  const group=document.createElement('fieldset'),legend=document.createElement('legend');legend.textContent=row.title||row.name||'مورد '+(index+1).toLocaleString('fa-IR');group.append(legend);
  for(const f of fields){
   const label=document.createElement('label'),caption=document.createElement('span');caption.textContent=f.label;label.append(caption);
   const current=row[f.key]??'';
   if(current.startsWith('{{')&&current.endsWith('}}')){const note=document.createElement('small');note.tabIndex=-1;note.dataset.rowId=row.id;note.dataset.itemField=f.key;note.textContent='این مقدار از منبع اصلی فروشگاه خوانده می‌شود.';label.append(note);group.append(label);continue}
   const input=document.createElement(f.type==='select'?'select':f.type==='textarea'?'textarea':'input');
   input.dataset.rowId=row.id;input.dataset.itemField=f.key;input.setAttribute('aria-label',f.label);input.required=!!f.required;
   if(f.type==='image'){
    input.type='file';input.accept='image/png,image/jpeg,image/webp';
    const picture=document.createElement('img');picture.alt='';picture.style.cssText='max-width:100%;max-height:150px;object-fit:contain';
    const preview=field.localImages?.[current]??current;
    if(/^(?:\/[^/]|https:\/\/|data:image\/(?:png|jpeg|webp);base64,)/.test(current)){picture.src=preview;label.append(picture)}
    input.onchange=async()=>{
     const file=input.files?.[0];input.value='';if(!file)return;
     const controls=[...container.querySelectorAll('input,textarea,select,button')].map(control=>[control,control.disabled]);
     for(const [control]of controls)control.disabled=true;
     container.setAttribute('aria-busy','true');
     try{
      const value=await upload(file);
      if(generations.get(container)!==generation||!container.isConnected||container.hidden)return;
      update(index,f.key,value);
     }catch(error){if(generations.get(container)===generation)fail(error.message)}
     finally{if(generations.get(container)===generation){for(const [control,disabled]of controls)control.disabled=disabled;container.removeAttribute('aria-busy')}}
    };
    if(current&&!f.required){
     const clear=document.createElement('button');clear.type='button';clear.textContent='حذف عکس';clear.onclick=()=>update(index,f.key,'');label.append(clear);
    }
   }else if(f.type==='select'){
    input.append(new Option('انتخاب کنید',''),...(f.options??[]).map(option=>new Option(option,option)));input.value=current;input.onchange=()=>update(index,f.key,input.value);
   }else if(f.type==='checkbox'){
    input.type='checkbox';input.checked=current==='true';input.onchange=()=>update(index,f.key,String(input.checked));
   }else{
    if(f.type==='number'){input.type='number';if(f.min!==undefined)input.min=String(f.min);if(f.max!==undefined)input.max=String(f.max)}
    if(f.type==='url')input.dir='ltr';input.value=current;input.maxLength=4000;
    // Commit on blur so typing does not recreate and defocus the entire form.
    input.onchange=()=>update(index,f.key,input.value);
   }
   label.append(input);group.append(label);
  }
  const actions=document.createElement('div');actions.className='line';
  for(const [text,disabled,action]of [
   ['بالا',index===0,()=>{const next=[...rows];[next[index-1],next[index]]=[next[index],next[index-1]];commit(next)}],
   ['پایین',index===rows.length-1,()=>{const next=[...rows];[next[index+1],next[index]]=[next[index],next[index+1]];commit(next)}],
   ['کپی مورد',rows.length>=max||Object.values(row).some(value=>value.includes('{{')),()=>{const next=[...rows];next.splice(index+1,0,{...row,id:crypto.randomUUID()});commit(next)}],
   ['حذف مورد',rows.length<=min||Object.values(row).some(value=>value.includes('{{')),()=>{if(confirm('این مورد از فهرست کنار گذاشته شود؟'))commit(rows.filter((_,i)=>i!==index))}]
  ]){const button=document.createElement('button');button.type='button';button.textContent=text;button.disabled=disabled;button.onclick=action;actions.append(button)}
  group.append(actions);container.append(group);
 });
 const add=document.createElement('button');add.type='button';add.textContent='افزودن مورد';add.disabled=rows.length>=max;add.onclick=()=>commit([...rows,{id:crypto.randomUUID(),...Object.fromEntries(fields.map(f=>[f.key,f.type==='checkbox'?'false':f.type==='number'?String(f.min??0):'']))}]);container.append(add);
}
