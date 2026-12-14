"use strict";
const byId=id=>document.getElementById(id);
const source=byId("source"), files=byId("files"), slug=byId("slug"), title=byId("title");
const error=byId("error"), review=byId("review"), done=byId("done"), empty=byId("empty");
let sample, pending;
function invalidate(){
  pending=undefined;
  review.hidden=done.hidden=error.hidden=true;
  empty.hidden=false;
}
function choose(name){
  invalidate();
  const base=name?.replace(/\.[^.]+$/,"").toLowerCase().replace(/[^a-z0-9]+/g,"-").replace(/^-|-$/g,"");
  slug.value="section-"+(base||"custom").slice(0,35)+"-"+crypto.randomUUID().slice(0,6);
}
source.oninput=invalidate;
slug.oninvalid=()=>byId("advanced").open=true;
files.onchange=()=>{
  sample=undefined;
  byId("selection").textContent=Array.from(files.files,f=>f.name).join(" + ");
  choose(Array.from(files.files).find(f=>/\.[jt]sx$/i.test(f.name))?.name);
};
async function run(task){
  error.hidden=true;
  const controls=document.querySelectorAll("fieldset");
  controls.forEach(c=>c.disabled=true);
  try{await task()}
  catch(e){
    error.textContent=e.message;
    error.hidden=false;
    error.scrollIntoView({block:"nearest"});
  }finally{controls.forEach(c=>c.disabled=false)}
}
async function request(path,data){
  const response=await fetch(path,data?{
    method:"POST",body:JSON.stringify(data),
    headers:{"Content-Type":"application/json","X-Studio-Token":document.querySelector("meta[name=studio-token]").content}
  }:{});
  const result=await response.json();
  if(!response.ok)throw Error(result.error||"ارتباط با استودیو برقرار نشد. صفحه را تازه کنید.");
  return result;
}
byId("sample").onclick=()=>run(async()=>{
  sample=await request("/sample");
  files.value="";
  choose(sample.jsx.name);
  title.value="انتخاب هفته";
  byId("selection").textContent=sample.jsx.name+" + "+sample.css.name;
});
async function selected(){
  if(sample)return sample;
  const list=Array.from(files.files);
  const jsx=list.filter(f=>/\.[jt]sx$/i.test(f.name)),css=list.filter(f=>/\.css$/i.test(f.name));
  if(jsx.length!==1||css.length>1||jsx.length+css.length!==list.length)
    throw Error("یک کامپوننت و حداکثر یک فایل CSS انتخاب کنید.");
  if(list.reduce((sum,f)=>sum+f.size,0)>1048576)throw Error("حجم فایل‌ها بیش از یک مگابایت است.");
  const read=async f=>({name:f.name,text:await f.text()});
  return {jsx:await read(jsx[0]),css:css.length?await read(css[0]):undefined};
}
function paths(id,list){
  byId(id).replaceChildren(...list.map(path=>{
    const item=document.createElement("li");
    item.textContent=path;
    return item;
  }));
}
function row(field){
  const label=document.createElement("label"), value=document.createElement("span"),input=document.createElement("input");
  label.className="row";
  value.dir="auto";
  value.textContent=field.value;
  input.name=field.key;
  input.value=field.label;
  input.maxLength=120;
  input.required=true;
  input.setAttribute("aria-label",field.label);
  label.append(value,input);
  return label;
}
choose();
source.onsubmit=event=>{
  event.preventDefault();
  run(async()=>{
    const data={id:slug.value,label:title.value,kind:byId("kind").value,...await selected()};
    const result=await request("/review",data);
    present(data,result);
  });
};
const sections=byId("sections");
let entries=[];
async function loadLibrary(selected){
  const list=await request("/sections");
  entries=list;
  const pages=Object.fromEntries(Array.from(byId("kind").options,o=>[o.value,o.text]));
  sections.replaceChildren(...entries.map(({kind,label,id},i)=>{
    const duplicate=entries.some((other,j)=>i!==j&&other.kind===kind&&other.label===label);
    return new Option(pages[kind]+" · "+label+(duplicate?" ("+id+")":""),String(i));
  }));
  const index=entries.findIndex(e=>e.id===selected?.id&&e.kind===selected?.kind);
  if(index>=0)sections.selectedIndex=index;
  byId("library").hidden=!list.length;
}
function mode(existing){
  source.hidden=existing;
  byId("sectionPicker").hidden=existing;
  byId("library").classList.toggle("editing",existing);
  byId("openSection").textContent=existing?"خواندن دوباره از قالب":"باز کردن برای ویرایش";
  byId("current").hidden=!existing;
  byId("apply").textContent=existing?"ذخیرهٔ تغییرات بخش":"افزودن به قالب محلی";
}
function canLeave(){
  if(!pending)return true;
  const titles=labels();
  const dirty=Object.keys(pending.edits).length||pending.result.fields.some(f=>titles[f.key]!==f.label);
  return !dirty||confirm("تغییرات ذخیره نشده‌اند. از آن‌ها صرف‌نظر می‌کنید؟");
}
function present(data,result){
    mode(!!data.existing);
    done.hidden=true;
    const previous=!data.existing&&pending&&JSON.stringify(data)===JSON.stringify(pending.data)?labels():{};
    const edits=Object.keys(previous).length?pending.edits:{};
    pending={data,ticket:result.ticket,edits,result,fixed:Object.keys(previous).length?pending.fixed:{}};
    byId("edit").hidden=true;
    byId("count").textContent=result.fields.length.toLocaleString("fa-IR")+" فیلد";
    byId("fields").replaceChildren(...result.fields.map(f=>row({...f,label:previous[f.key]??f.label})));
    paths("paths",result.files);
    empty.hidden=true;
    review.hidden=false;
    refreshDesign();
    review.scrollIntoView({block:"start"});
 }
byId("openSection").onclick=()=>{
  const entry=entries[sections.selectedIndex];
  if(!entry||!canLeave())return;
  run(async()=>{
    const data={existing:true,kind:entry.kind,id:entry.id};
    const result=await request("/review",data);
    byId("location").textContent="در حال ویرایش "+sections.selectedOptions[0].text;
    present(data,result);
  });
};
byId("cancel").onclick=()=>{
  if(!canLeave())return;
  mode(false);
  invalidate();
};
loadLibrary().catch(e=>{error.hidden=false;error.textContent=e.message});
const inputs=()=>Array.from(review.querySelectorAll("#fields input"));
const labels=()=>Object.fromEntries(inputs().map(input=>[input.name,input.value.trim()]));
byId("apply").onclick=()=>{
  if(!pending||inputs().some(input=>!input.reportValidity()))return;
  run(async()=>{
    const {data,ticket}=pending;
    const result=await request("/apply",{...data,ticket,edits:pending.edits,labels:labels()});
    pending=undefined;
    review.hidden=true;
    done.hidden=false;
    mode(false);
    byId("success").textContent=data.existing?(result.files.length?"تغییرات بخش ذخیره شد":"تغییری برای ذخیره وجود نداشت"):"بخش به قالب محلی اضافه شد";
    byId("result").textContent="«"+(data.label??entries.find(e=>e.id===data.id&&e.kind===data.kind)?.label)+"» با "+result.fields.length.toLocaleString("fa-IR")+" فیلد قابل ویرایش";
    paths("saved",result.files);
    source.reset();
    slug.value="section-"+crypto.randomUUID().slice(0,6);
    sample=undefined;
    byId("selection").textContent="";
    done.focus();
    await loadLibrary(data);
  });
};
byId("again").onclick=()=>{choose();files.focus()};

// Construct nodes from the converter's validated elements. Never load the input
// module or turn its strings into HTML. Keep the section CSS in its own viewport.
const stage=byId("stage"), device=byId("device"), frame=stage.querySelector("iframe");
let resize,onFieldFocus;
new ResizeObserver(()=>resize?.()).observe(stage);
device.onchange=()=>resize?.();
function showDesign({fields,preview:{tree,css,images}}){
  const doc=frame.contentDocument;
  const values=new Map(fields.map(f=>[f.key,f.value]));
  const missing=fields.filter(f=>f.type==="image"&&!images[f.key]&&!f.connected);
  byId("notice").textContent=missing.length?"تصویرهای خارج از پوشهٔ public، ناموجود یا بیش از سقف ۸ مگابایت در پیش‌نمایش نمایش داده نمی‌شوند.":"";
  const style=doc.createElement("style");
  style.textContent=`
    @font-face{font-family:fa;src:url(/regular.woff)}
    @font-face{font-family:fa;font-weight:bold;src:url(/bold.woff)}
    body{margin:0;font:18px/1.7 fa,sans-serif;direction:rtl;color:#183a36;display:flow-root}
    img{max-width:100%}a{color:#096656;text-decoration:underline}
    [data-key],[data-bg]{cursor:pointer}
    [data-active]{outline:3px solid #00846e!important;outline-offset:-3px}
  `+css;
  doc.head.replaceChildren(style);
  const placeholder="data:image/svg+xml,"+encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="160" height="90"><rect width="100%" height="100%" fill="#e1eae6"/><path d="M56 60l16-20 8 8 10-12 16 24Z" fill="#73938a"/></svg>');
  const imageURL=key=>images[key]||placeholder;
  function element(view){
    if(view.space!==undefined)return doc.createTextNode(view.space);
    if(view.text){
      const span=doc.createElement("span");
      span.dataset.key=view.text;
      span.textContent=view.before+values.get(view.text)+view.after;
      return span;
    }
    const node=doc.createElement(view.tag);
    for(const [name,value] of Object.entries(view.attrs)){
      if(["href","src","srcSet","loading","id"].includes(name))continue;
      node.setAttribute(name==="className"?"class":name,value);
    }
    if(view.tag==="img")node.src=imageURL(view.field);
    if(view.tag==="source")node.srcset=imageURL(view.field);
    if(view.field)node.dataset.key=view.field;
    if(view.altField){node.dataset.alt=view.altField;node.alt=values.get(view.altField)}
    Object.assign(node.style,view.style);
    if(view.background){
      node.dataset.key=view.background;
      node.style.backgroundImage='url("'+imageURL(view.background)+'")';
    }
    if(view.attrs.className)node.dataset.commerceStyle=(pending.result.type??pending.data.id);
    if(view.backgrounds){
      const prefix="--commerce-"+(pending.result.type??pending.data.id)+"-";
      node.dataset.bg=prefix+"field";
      for(const key of view.backgrounds)node.style.setProperty(prefix+key,'url("'+imageURL(key)+'")');
    }
    if(view.field&&view.children[0]?.text===view.field)node.textContent=values.get(view.field);
    else node.append(...view.children.map(element));
    return node;
  }
  doc.body.replaceChildren(...tree.map(element));
  function activeKey(node){
    if(node.dataset.bg)return doc.defaultView.getComputedStyle(node).getPropertyValue(node.dataset.bg).trim();
    if(node.matches("picture > img")){
      for(const source of node.parentElement.querySelectorAll("source")){
        if(source.media&&!doc.defaultView.matchMedia(source.media).matches)continue;
        if(!node.currentSrc||node.currentSrc===source.srcset)return source.dataset.key;
      }
    }
    return node.dataset.key;
  }
  function mark(key){
    for(const el of doc.querySelectorAll("[data-key],[data-bg]")){
      el.toggleAttribute("data-active",!!key&&(activeKey(el)===key||el.dataset.alt===key));
    }
  }
  onFieldFocus=e=>{
    const key=e.target.name;
    if(!key)return;
    selectField(key);
    mark(key);
  };
  doc.onclick=e=>{
    e.preventDefault();
    let node=e.target.closest("[data-key],[data-bg]");
    while(node){
      const input=inputs().find(i=>i.name===activeKey(node));
      if(input){
        input.focus({preventScroll:true});
        input.select();
        edit.scrollIntoView({block:"nearest"});
        return;
      }
      node=node.parentElement?.closest("[data-key],[data-bg]");
    }
  };
  resize=()=>{
    if(review.hidden)return;
    const width=Number(device.value);
    const scale=Math.min(1,stage.clientWidth/width);
    frame.width=width;
    frame.style.transform="scale("+scale+") translateX(-50%)";
    const height=Math.min(560,Math.max(96,Math.ceil(doc.body.getBoundingClientRect().height)));
    frame.height=height;
    stage.style.height=Math.ceil(height*scale)+2+"px";
  };
  resize();
  doc.fonts.ready.then(resize);
  for(const image of doc.images)image.onload=resize;
}

const edit=byId("edit"), photo=byId("photo"), valueInput=byId("value");
const binding=byId("binding");
const examples={
  "store.name":"فروشگاه نمونه","store.seo_description":"معرفی فروشگاه نمونه",
  "product.name":"نام محصول نمونه","product.brand":"برند نمونه","product.priceToman":"۲۵۰٬۰۰۰ تومان",
  "product.shortDescription":"معرفی کوتاه محصول نمونه","product.description":"توضیحات محصول نمونه",
  "category.name":"نام دستهٔ نمونه","category.description":"معرفی دستهٔ نمونه"
};
function activeSource(field){
  const {edits}=pending;
  const key=Object.hasOwn(edits,field.key)?edits[field.key]?.source:field.source;
  return field.options.find(o=>o.key===key);
}
function selectField(key){
  const field=pending.result.fields.find(f=>f.key===key);
  const linked=activeSource(field);
  const image=field.type==="image";
  edit.hidden=false;
  edit.dataset.key=key;
  byId("editing").textContent=labels()[key]||field.label;
  byId("bindingLabel").hidden=!field.options.length;
  binding.replaceChildren(new Option(image?"عکس ثابت":"متن ثابت",""),...field.options.map(o=>new Option(o.label,o.key)));
  binding.value=linked?.key||"";
  byId("sourceHint").textContent=linked?(
    linked.key==="product.priceToman"?"قیمت ثبت‌شدهٔ محصول به تومان نمایش داده می‌شود. انتخاب تنوع در سبد خرید این متن را تغییر نمی‌دهد.":
    "فروشنده این مقدار را از "+({"product":"صفحهٔ ویرایش محصول","category":"بخش دسته‌بندی‌ها","store":"شناسنامهٔ فروشگاه"})[linked.key.split(".")[0]]+" تغییر می‌دهد."
  ):image&&field.source&&!pending.edits[key]?"برای قطع اتصال، عکس جایگزین را انتخاب کنید.":"";
  valueInput.hidden=image||!!linked;
  byId("replacement").hidden=!image||!!linked;
  valueInput.value=valueInput.hidden?"":pending.edits[key]??field.value;
  photo.value="";
  byId("resetEdit").hidden=!Object.hasOwn(pending.edits,key);
}
binding.onchange=()=>{
  const key=edit.dataset.key;
  const {edits,fixed}=pending;
  const field=pending.result.fields.find(f=>f.key===key);
  if(binding.value){
    if(typeof edits[key]==="string")fixed[key]=edits[key];
    if(binding.value===field.source)delete edits[key];
    else edits[key]={source:binding.value};
  }else if(Object.hasOwn(fixed,key)||field.source)edits[key]=fixed[key]??"";
  else delete edits[key];
  selectField(key);
  refreshDesign();
};
function refreshDesign(){
  const {result,edits}=pending;
  const images={...result.preview.images};
  const cells=new Map(inputs().map(input=>[input.name,input.previousElementSibling]));
  const fields=result.fields.map(field=>{
    const {key,type}=field;
    const linked=activeSource(field);
    const value=linked?examples[linked.key]||linked.label:edits[key]??field.value;
    if(type==="image"){
      if(linked)delete images[key];
      else if(edits[key])images[key]=value;
    }
    const cell=cells.get(key);
    cell.textContent=value;
    if(type==="image"){
      cell.dir="rtl";
      cell.title=linked?.label||field.value;
      if(images[key]){
        const thumb=document.createElement("img");
        thumb.src=images[key];
        thumb.alt=field.label;
        cell.replaceChildren(thumb);
      }else cell.textContent=linked?"":"تصویر در دسترس نیست";
      if(!linked&&edits[key]){
        const note=document.createElement("small");
        note.textContent="عکس جایگزین انتخاب شد";
        cell.append(note);
      }
    }
    if(linked){
      const badge=document.createElement("small");
      badge.className="linked";
      badge.textContent="متصل به "+linked.label;
      cell.append(badge);
    }
    return {...field,value,connected:!!linked};

  });
  byId("sampleNotice").hidden=!fields.some(f=>f.connected);
  showDesign({fields,preview:{...result.preview,images}});
  byId("resetEdit").hidden=!Object.hasOwn(edits,edit.dataset.key);
}
byId("fields").addEventListener("focusin",event=>onFieldFocus?.(event));
byId("fields").oninput=e=>byId("editing").textContent=e.target.value;
valueInput.oninput=()=>{
  pending.edits[edit.dataset.key]=valueInput.value;
  refreshDesign();
};
byId("resetEdit").onclick=()=>{
  delete pending.fixed[edit.dataset.key];
  delete pending.edits[edit.dataset.key];
  selectField(edit.dataset.key);
  refreshDesign();
};
photo.onchange=()=>{
  const file=photo.files[0];
  photo.value="";
  if(!file)return;
  const key=edit.dataset.key;
  run(async()=>{
    const others=Object.entries(pending.edits).reduce((sum,[k,v])=>sum+(k!==key&&typeof v==="string"&&v.startsWith("data:image/")&&k.startsWith("image")?Math.floor(v.split(",")[1].replace(/=+$/,"").length*3/4):0),0);
    if(others+file.size>8*1024*1024)throw Error("حجم کل تصاویر جایگزین حداکثر ۸ مگابایت است.");
    if(!["image/jpeg","image/png","image/webp"].includes(file.type))throw Error("تصویر باید PNG، JPEG یا WebP باشد.");
    const src=await new Promise((resolve,reject)=>{
      const reader=new FileReader();
      reader.onerror=()=>reject(Error("خواندن عکس ممکن نیست."));
      reader.onload=()=>resolve(reader.result);
      reader.readAsDataURL(file);
    });
    const check=new Image();
    check.src=src;
    try{await check.decode()}catch{throw Error("فایل تصویر خوانا نیست.")}
    pending.edits[key]=src;
    refreshDesign();
  });
};
