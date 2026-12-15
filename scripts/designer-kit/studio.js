import {renderListEditor} from "./studio-list-editor.mjs";
import {assetPath,statusNames,projectReport} from "./project-report.mjs";
const byId=id=>document.getElementById(id);
const source=byId("source"), files=byId("files"), slug=byId("slug"), title=byId("title");
const error=byId("error"), review=byId("review"), done=byId("done"), empty=byId("empty");
let sample, pending, selectedAssets;
function invalidate(){
  pending=undefined;
  review.hidden=done.hidden=error.hidden=true;
  empty.hidden=false;
}
function choose(name){
  selectedAssets=undefined;
  invalidate();
  const base=name?.replace(/\.[^.]+$/,"").toLowerCase().replace(/[^a-z0-9]+/g,"-").replace(/^-|-$/g,"");
  slug.value="section-"+(base||"custom").slice(0,35)+"-"+crypto.randomUUID().slice(0,6);
}
source.oninput=invalidate;
slug.oninvalid=()=>byId("advanced").open=true;
files.onchange=()=>{
  sample=undefined;
  byId("selection").textContent=Array.from(files.files,f=>f.name).join(" + ");
  choose(Array.from(files.files).find(f=>/\.(?:[jt]sx|html?)$/i.test(f.name))?.name);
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
for(const kind of ["slider","swiper"])byId(kind+"Sample").onclick=()=>run(async()=>{
  sample=await request("/sample-"+kind);
  files.value="";
  choose(sample.jsx.name);
  title.value="اسلایدر پیشنهادها";
  byId("selection").textContent=sample.jsx.name+" + "+sample.css.name;
});
async function selected(){
  if(sample)return sample;
  const list=Array.from(files.files);
  const jsx=list.filter(f=>/\.(?:[jt]sx|html?)$/i.test(f.name)),css=list.filter(f=>/\.css$/i.test(f.name));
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
const sections=byId("sections"),pageSelect=byId("pageSelect");
let entries=[],library;
function sectionInfo(){
  const item=entries[sections.selectedIndex];
  byId("attachmentFindings").hidden=true;
  byId("attachmentReport").hidden=!item?.runtime;
  if(!item)return;
  const purchase=item.type==="product-main";
  byId("openSection").hidden=!item.editable;
  byId("moveUp").disabled=sections.selectedIndex===0;
  byId("moveDown").disabled=sections.selectedIndex===entries.length-1;
  const toggle=byId("toggleSection");
  toggle.textContent=item.hidden?"نمایش بخش":"پنهان کردن";
  toggle.disabled=purchase||(!item.hidden&&entries.filter(e=>!e.hidden).length===1);
  byId("copySection").disabled=purchase||entries.length>=40;
  byId("removeSection").disabled=purchase||!entries.some(other=>other!==item&&!other.hidden);
  byId("sectionHelp").textContent=purchase?
    "عکس، قیمت، موجودی و تنوع‌ها از مدیریت محصولات می‌آیند. بخش خرید همیشه فعال است.":
    !item.editable?"ویرایش محتوای این بخش در پنل مدیریت انجام می‌شود.":
    item.hidden?"این بخش در فروشگاه نمایش داده نمی‌شود. محتوای آن محفوظ است.":"";
}
byId("attachmentReport").onclick=()=>run(async()=>{
 const entry=entries[sections.selectedIndex];if(!entry?.runtime)return;
 const result=await request("/attachment-report",{type:entry.type});
 if(entries[sections.selectedIndex]?.id!==entry.id)return;
 const panel=byId("attachmentFindings");panel.replaceChildren();panel.hidden=false;
 const heading=document.createElement('h3');heading.textContent='گزارش اتصال '+result.label;
 const summary=document.createElement('p');summary.textContent=result.referenced.toLocaleString('fa-IR')+' فیلد دارای ارجاع از '+result.fields.toLocaleString('fa-IR')+' فیلد تعریف‌شده. این گزارش بررسی سورس است و عملکرد واقعی را تأیید نمی‌کند.';
 panel.append(heading,summary);
 const kinds={'static-content':'متن ثابت','static-media':'رسانه یا پیوند ثابت','dynamic-content':'عبارت پویا','business-data':'داده و عملیات فروش','missing-definition':'تعریف فیلد ناقص','unreferenced-field':'ارجاع یافت نشد','source-error':'سورس قابل خواندن نیست'};
 const list=document.createElement('ul');for(const item of result.findings){const row=document.createElement('li'),location=document.createElement('bdi');location.dir='ltr';location.textContent=item.file+':'+item.line;row.append(document.createTextNode((kinds[item.kind]??item.kind)+' · '),location,document.createTextNode(' · '+item.reason));list.append(row)}panel.append(list);
 if(result.truncated){const note=document.createElement("p");note.textContent="گزارش طولانی است؛ فقط ۵۰۰ مورد نخست نمایش داده می‌شود.";panel.append(note)}
 if(!result.findings.length){const note=document.createElement('p');note.textContent='در محدودهٔ این اسکن موردی پیدا نشد؛ این نتیجه تضمین پوشش همهٔ طراحی نیست.';panel.append(note)}
 const download=document.createElement('button');download.type='button';download.textContent='دریافت گزارش';download.onclick=()=>{const url=URL.createObjectURL(new Blob([JSON.stringify(result,null,2)],{type:'application/json'})),link=document.createElement('a');link.href=url;link.download=entry.type+'-attachment-report.json';link.click();setTimeout(()=>URL.revokeObjectURL(url),1000)};panel.append(download);
});
function listSections(selected){
  resetTransfer();
  byId("fullPreview").disabled=pageSelect.value==="page";
  byId("fullPreview").title=pageSelect.value==="page"?"ابتدا یک صفحهٔ دارای نشانی بسازید.":"";
  byId("pageSettings").hidden=!pageSelect.value.startsWith("page:");
  byId("addressActions").hidden=byId("pageSettings").hidden;
  byId("addressActions").open=false;
  byId("nextKey").value="";
  byId("history").hidden=!library.undo&&!library.redo;
  for(const action of ["undo","redo"]){
    byId(action).hidden=!library[action];
    byId(action).textContent=(action==="undo"?"برگرداندن ":"تکرار ")+(library[action]||"");
  }
  byId("pageStatus").textContent="";
  entries=library.pages.find(p=>p.kind===pageSelect.value)?.sections??[];
  sections.replaceChildren(...entries.map(({label,id,hidden},i)=>{
    const duplicate=entries.some((other,j)=>i!==j&&other.label===label);
    return new Option((i+1).toLocaleString("fa-IR")+" · "+label+(duplicate?" ("+id+")":"")+(hidden?" · پنهان":""),id);
  }));
  if(entries.some(e=>e.id===selected))sections.value=selected;
  sectionInfo();
}
const destination=byId("kind");
const pageNames=Object.fromEntries(Array.from(destination.options,o=>[o.value,o.text]));
const pageLabel=p=>p.kind.startsWith("page:")?
  (p.seo.title||"صفحهٔ اختصاصی")+" · \u2066/pages/"+p.kind.slice(5)+"\u2069":pageNames[p.kind];
function showPages(data,selected){
  library=data;
  const previous=destination.value;
  for(const select of [pageSelect,destination]){
    select.replaceChildren(...library.pages.map(p=>new Option(pageLabel(p),p.kind)));
  }
  if(library.pages.some(p=>p.kind===previous))destination.value=previous;
  if(library.pages.some(p=>p.kind===selected?.kind))pageSelect.value=selected.kind;
  listSections(selected?.id);
  byId("library").hidden=!library.pages.length;
}
const pageDialog=byId("contentDialog"),pageForm=byId("contentForm"),keyInput=byId("contentKey");
function displayPath(){
  byId("contentPath").textContent="/pages/"+(keyInput.value||"about");
}
function editPage(create){
  if(pending&&!canLeave())return;
  const current=library.pages.find(p=>p.kind===pageSelect.value);
  pageForm.reset();
  byId("dialogTitle").textContent=create?"ساخت صفحهٔ اختصاصی":"تنظیمات صفحه";
  byId("contentHint").textContent=create?"صفحه از روی الگوی محتوایی ساخته می‌شود. برای نشانی از حروف کوچک انگلیسی، عدد، خط تیره یا زیرخط استفاده کنید.":"برای ویرایش نشانی، بخش «تغییر نشانی یا حذف صفحه» را باز کنید.";
  byId("contentTitle").value=create?"":current.seo.title;
  byId("contentDescription").value=create?"":current.seo.description;
  byId("contentNoindex").checked=!create&&!!current.seo.noindex;
  keyInput.readOnly=!create;
  keyInput.value=create?"":current.kind.slice(5);
  byId("contentError").textContent="";
  byId("submitPage").textContent=create?"ساخت صفحه":"ذخیرهٔ تنظیمات";
  displayPath();
  pageDialog.showModal();
}
byId("newPage").onclick=()=>editPage(true);
byId("pageSettings").onclick=()=>editPage(false);
byId("cancelPage").onclick=()=>pageDialog.close();
keyInput.oninput=displayPath;
pageForm.onsubmit=async event=>{
  event.preventDefault();
  const controls=pageForm.querySelector("fieldset");
  if(controls.disabled)return;
  controls.disabled=true;
  const key=keyInput.value,create=!keyInput.readOnly;
  try{
    const updated=await request("/content-page",{key,create,revision:library.revision,
      title:byId("contentTitle").value,description:byId("contentDescription").value,noindex:byId("contentNoindex").checked});
    invalidate();
    showPages(updated,{kind:"page:"+key,id:create?undefined:sections.value});
    destination.value=pageSelect.value;
    byId("pageStatus").textContent=(create?"صفحه ساخته شد. بخش دلخواه را باز کنید.":"تنظیمات صفحه ذخیره شد.")+" تغییرات فقط در قالب محلی است.";
    pageDialog.close();
  }catch(error){byId("contentError").textContent=error.message}
  finally{controls.disabled=false}
};
pageDialog.oncancel=e=>{if(pageForm.querySelector("fieldset").disabled)e.preventDefault()};
async function loadLibrary(selected){
  showPages(await request("/pages"),selected);
}
pageSelect.onchange=()=>{
  byId("pageStatus").textContent="";
  listSections();
  if(!pending)byId("kind").value=pageSelect.value;
};
sections.onchange=()=>{byId("pageStatus").textContent="";sectionInfo()};
function finishOperation(updated,selection,message){
  invalidate();
  showPages(updated,selection);
  destination.value=pageSelect.value;
  byId("pageStatus").textContent=message;
}
for(const [button,action] of [["moveUp","up"],["moveDown","down"],["toggleSection","toggle"],["copySection","duplicate"],["removeSection","remove"]]){
  byId(button).onclick=()=>{
    const entry=entries[sections.selectedIndex];
    if(!canLeave())return;
    if(action==="remove"&&!confirm("بخش «"+sections.selectedOptions[0].text+"» از این صفحهٔ محلی حذف شود؟"))return;
    run(async()=>{
      const updated=await request("/layout",{kind:entry.kind,id:entry.id,revision:library.revision,action});
      finishOperation(updated,{kind:entry.kind,id:updated.selected},action==="duplicate"?"نسخهٔ مستقل بخش انتخاب شد. برای تغییر محتوا آن را باز کنید.":"چیدمان محلی ذخیره شد.");
    });
  };
}
for(const action of ["undo","redo"]){
  byId(action).onclick=()=>{
    if(!canLeave())return;
    run(async()=>{
      const updated=await request("/history",{revision:library.revision,action});
      const kind=updated.pages.some(p=>p.kind===updated.focus)?updated.focus:pageSelect.value;
      finishOperation(updated,{kind,id:sections.value},"تغییر در نسخهٔ محلی ثبت شد.");
    });
  };
}
for(const [button,action] of [["renamePage","rename"],["removePage","remove"]]){
  byId(button).onclick=()=>{
    const kind=pageSelect.value;
    if(!kind.startsWith("page:")||!canLeave())return;
    const old=kind.slice(5);
    const key=action==="rename"?byId("nextKey").value.trim():undefined;
    if(action==="rename"&&!byId("nextKey").reportValidity())return;
    const question=action==="rename"?"نشانی /pages/"+old+" به /pages/"+key+" تغییر کند؟":"صفحهٔ /pages/"+old+" و محتوای آن از قالب محلی حذف شود؟";
    if(!confirm(question+"\nاین تغییر فقط محلی است. پیوندهای بیرونی و صفحهٔ منتشرشده تغییر نمی‌کنند."))return;
    run(async()=>{
      const updated=await request("/manage-page",{kind,revision:library.revision,action,key});
      finishOperation(updated,{kind:key?"page:"+key:"page"},key?"نشانی محلی تغییر کرد. پیوندهای بیرونی را بررسی کنید.":"صفحه از پروژهٔ محلی حذف شد.");
    });
  };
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
function sliderMode(){
  const enabled=byId("asSlider").value!=="no";
  if(enabled&&pending.result.fields.some(f=>activeSource(f))){
    byId("asSlider").value="no";
    sliderMode();
    error.hidden=false;
    error.textContent="ابتدا اتصال فیلدها به دادهٔ زنده را بردارید. اسلایدها به مقدار ثابت نیاز دارند.";
    return;
  }
  byId("layoutHelp").textContent=({
    no:pending.result.canPreserve?"تعداد موارد ثابت می‌ماند. برای افزودن و جابه‌جایی، گزینهٔ مدیریت تعداد و ترتیب را انتخاب کنید.":"ساختار موارد برای تکرار یکسان نیست. با حفظ طرح، تعداد موارد ثابت می‌ماند.",
    preserve:pending.result.swiper?"تنظیمات پشتیبانی‌شدهٔ Swiper حفظ می‌شوند. حرکت و دکمه‌ها را بعد از ذخیره در پیش‌نمایش کامل صفحه بررسی کنید.":"چیدمان و سبک‌های پشتیبانی‌شده حفظ می‌شوند. فروشنده می‌تواند موارد را اضافه، حذف و مرتب کند. جاوااسکریپت طرح اجرا نمی‌شود.",
    yes:"تصاویر، متن و لینک‌ها منتقل می‌شوند. ظاهر و حرکت استاندارد کیت جایگزین طرح اصلی می‌شود."
  })[byId("asSlider").value];
  for(const input of inputs())input.readOnly=enabled||!!pending.result.builtin;
  byId("fieldsTitle").textContent=enabled?"محتوای اسلایدها":pending.result.builtin?"محتوای بخش":"۲. نام فیلدها در پنل";
  byId("fieldsHelp").textContent=enabled?"برای تغییر مقدار، فیلد را انتخاب کنید. نام ورودی‌ها در پنل اسلایدر ثابت است.":"برای ویرایش مقدار، نام فیلد را انتخاب کنید.";
  byId("edit").hidden=true;
}
byId("asSlider").onchange=()=>{
  sliderMode();
  const enabled=byId("asSlider").value==="yes";
  paths("paths",pending.result.files.filter(file=>!enabled||!file.endsWith(".css")));
  refreshDesign();
};
byId("slideIndex").onchange=()=>refreshDesign();
function present(data,result){
    mode(!!data.existing);
    byId("editHelp").textContent=result.builtin?
      "نمای سادهٔ فیلدهای این بخش را می‌بینید. ظاهر نهایی و اطلاعات زنده در پیش‌نمایش فروشگاه نمایش داده می‌شوند.":
      "محتوا فقط در همین بخش تغییر می‌کند. نام فیلدها برای همهٔ بخش‌های هم‌نوع مشترک است.";
    byId("fieldsTitle").textContent=result.builtin?"محتوای بخش":"۲. نام فیلدها در پنل";
    byId("fieldsHelp").textContent=result.builtin?"برای ویرایش مقدار، نام فیلد را انتخاب کنید.":"کنار هر مقدار اولیه، نامی بنویسید که برای فروشنده روشن باشد.";
    done.hidden=true;
    const previous=!data.existing&&pending&&JSON.stringify(data)===JSON.stringify(pending.data)?labels():{};
    const edits=Object.keys(previous).length?pending.edits:{};
    pending={assets:data.existing?undefined:selectedAssets,data,ticket:result.ticket,edits,result,fixed:Object.keys(previous).length?pending.fixed:{}};
    if(result.builtin)device.value=window.innerWidth<760?"390":"1280";
    byId("edit").hidden=true;
    byId("count").textContent=result.fields.length.toLocaleString("fa-IR")+" فیلد";
    byId("fields").replaceChildren(...result.fields.map(f=>row({...f,label:previous[f.key]??f.label})));
    byId("sliderChoice").hidden=!result.slideCount||!!data.existing;
    byId("sliderCount").textContent=(result.slideCount||0).toLocaleString("fa-IR")+(result.markedSlider?" اسلاید شناسایی شد":" مورد تصویری مشابه پیدا شد");
    byId("asSlider").options[0].hidden=!!result.swiper;
    byId("asSlider").value=result.swiper?"preserve":"no";
    if(result.swiper)byId("sliderCount").textContent="Swiper React · "+result.slideCount.toLocaleString("fa-IR")+" اسلاید";
    byId("slideIndex").replaceChildren(...(result.preview.slides||[]).map((_,i)=>new Option("اسلاید "+(i+1).toLocaleString("fa-IR"),String(i))));
    const original=byId("asSlider").querySelector('[value="preserve"]');
    original.hidden=original.disabled=!result.canPreserve;
    byId("asSlider").options[0].textContent=result.sliderOnly?"بیش از ۳۰ فیلد است. برای تبدیل انتخاب کنید":"حفظ طرح و ویرایش فیلدهای ثابت";
    if(result.slideCount&&!data.existing){
      sliderMode();
      if(window.innerWidth<760)device.value="390";
    }
    else for(const input of inputs())input.readOnly=!!result.builtin;
    paths("paths",result.files);
    empty.hidden=true;
    review.hidden=false;
    refreshDesign();
    review.scrollIntoView({block:"start"});
 }
byId("openSection").onclick=()=>{
  const entry=entries[sections.selectedIndex];
  if(!entry?.editable||!canLeave())return;
  run(async()=>{
    const data={existing:true,kind:entry.kind,id:entry.id};
    const result=await request("/review",data);
    byId("location").textContent=pageSelect.selectedOptions[0].text+" · "+sections.selectedOptions[0].text;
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
function prepareDownload({data,result,edits}){
  const link=byId("downloadChanges");
  if(link.href)URL.revokeObjectURL(link.href);
  link.removeAttribute("href");
  byId("handoff").hidden=true;
  if(!data.existing||result.slider)return;
  const {theme,version,id,type}=result;
  const [kind,pageKey]=result.kind.split(":");
  const changes=result.fields.flatMap(({key,type,value:before,source,localImages,inherited,fallback,required})=>{
    let value=edits[key];
    if(value?.inherit===true)return fallback&&!required&&!source?[{key,type,operation:'inherit',before,before_present:!inherited}]:[];

    if(type==='list'&&typeof value==='string'){
      const field=result.fields.find(field=>field.key===key),rows=JSON.parse(value);
      for(const row of rows)for(const child of field.item_fields??[])if(child.type==='image'&&localImages?.[row[child.key]])row[child.key]=localImages[row[child.key]];
      value=JSON.stringify(rows);
    }
    return !source&&typeof value==="string"&&(value!==before||inherited)&&(["text","textarea","url","image","list","number","select","checkbox"].includes(type))
      ?[{key,type,operation:"set",before,before_present:!inherited,value}]:[];
  });
  if(!changes.length)return;
  const content={format:"commerce-section-v2",theme,version,kind,pageKey:pageKey??"default",id,type,changes};
  link.href=URL.createObjectURL(new Blob([JSON.stringify(content)],{type:"application/json"}));
  link.download=kind+(pageKey?"-"+pageKey:"")+"-"+id+".json";
  byId("handoff").hidden=false;
}
byId("apply").onclick=()=>{
  if(!pending||inputs().some(input=>!input.reportValidity()))return;
  run(async()=>{
    const {data,ticket}=pending;
    const slider=byId("asSlider").value!=="no",preserve=byId("asSlider").value==="preserve";
    if(pending.result.sliderOnly&&!slider)throw Error("برای این تعداد فیلد، تبدیل به اسلایدر را انتخاب کنید یا طرح را به چند بخش کوچک‌تر تقسیم کنید.");
    const result=await request("/apply",{...data,ticket,slider,preserve,edits:pending.edits,labels:labels()});
    prepareDownload(pending);
    pending=undefined;
    review.hidden=true;
    done.hidden=false;
    mode(false);
    byId("success").textContent=data.existing?(result.files.length?"تغییرات بخش ذخیره شد":"تغییری برای ذخیره وجود نداشت"):"بخش به قالب محلی اضافه شد";
    byId("result").textContent="«"+(data.label??entries.find(e=>e.id===data.id&&e.kind===data.kind)?.label)+"» با "+(result.slider?result.slideCount.toLocaleString("fa-IR")+" اسلاید قابل مدیریت":result.fields.length.toLocaleString("fa-IR")+" فیلد قابل ویرایش");
    paths("saved",result.files);
    source.reset();
    byId("kind").value=data.kind;
    slug.value="section-"+crypto.randomUUID().slice(0,6);
    sample=selectedAssets=undefined;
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
  const missing=fields.filter(f=>f.type==="image"&&f.value&&!images[f.key]&&!f.connected);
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
    if(view.field&&view.children[0]?.text===view.field)node.textContent=values.get(view.field)||view.placeholder||"";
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
    if(!byId("slidePreview").hidden){
      const index=pending.result.preview.slides.findIndex(row=>Object.values(row).includes(key));
      if(index>=0&&byId("slideIndex").selectedIndex!==index){
        byId("slideIndex").selectedIndex=index;
        refreshDesign();
      }
    }
    selectField(key);
    mark(key);
  };
  doc.onclick=e=>{
    e.preventDefault();
    let node=e.target.closest("[data-key],[data-bg]");
    while(node){
      const input=inputs().find(i=>i.name===activeKey(node));
      if(input){
        if(document.activeElement===input)selectField(input.name);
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
  if(!field)return;
  const linked=activeSource(field);
  const image=field.type==="image",list=field.type==="list",inherit=pending.edits[key]?.inherit===true;
  edit.hidden=false;
  edit.dataset.key=key;
  byId("editing").textContent=labels()[key]||field.label;
  byId("bindingLabel").hidden=!field.options.length||byId("asSlider").value!=="no";
  binding.replaceChildren(new Option(image?"عکس ثابت":"متن ثابت",""),...field.options.map(o=>new Option(o.label,o.key)));
  binding.value=linked?.key||"";
  byId("sourceHint").textContent=linked?(
    linked.key==="product.priceToman"?"قیمت ثبت‌شدهٔ محصول به تومان نمایش داده می‌شود. انتخاب تنوع در سبد خرید این متن را تغییر نمی‌دهد.":
    "فروشنده این مقدار را از "+({"product":"صفحهٔ ویرایش محصول","category":"بخش دسته‌بندی‌ها","store":"شناسنامهٔ فروشگاه"})[linked.key.split(".")[0]]+" تغییر می‌دهد."
  ):image&&field.source&&!pending.edits[key]?"برای قطع اتصال، عکس جایگزین را انتخاب کنید.":"";
  const typed=['select','checkbox','number'].includes(field.type),raw=pending.edits[key]??field.value;
  valueInput.hidden=image||list||typed||!!linked||inherit;
  for(const [type,container]of [['select','choiceEditor'],['checkbox','toggleEditor'],['number','numberEditor']])byId(container).hidden=field.type!==type||!!linked||inherit;
  const choices=byId('choiceValue');choices.replaceChildren(new Option('انتخاب کنید',''),...(field.choices??[]).map(option=>new Option(option,option)));choices.value=typeof raw==='string'?raw:'';
  byId('toggleValue').checked=raw==='true';
  const number=byId('numberValue');number.min=String(field.min??(pending.result.type==='product-grid'&&key==='limit'?1:0));number.max=String(field.max??(pending.result.type==='product-grid'&&key==='limit'?24:1000000));number.value=typeof raw==='string'?raw:'';
  for(const control of [choices,byId('toggleValue'),number]){control.required=!!field.required&&control.type!=='checkbox';control.setAttribute('aria-label',field.label)}
  byId("listEditor").hidden=!list||inherit;
  byId("clearImage").hidden=!image||!!linked||!!field.source||!!field.required||inherit;
  byId("inheritValue").hidden=!field.fallback||!!field.source||inherit;
  if(list&&!inherit)renderListEditor(byId("listEditor"),{field,raw:pending.edits[key]??field.value,change:raw=>{pending.edits[key]=raw;refreshDesign();selectField(key)},upload:readListPhoto,fail:message=>{error.textContent=message;error.hidden=false}});
  valueInput.inputMode=field.type==="number"?"numeric":"text";
  byId("replacement").hidden=!image||!!linked;
  valueInput.value=valueInput.hidden?"":pending.edits[key]??field.value;
  if(inherit)byId("sourceHint").textContent="مقدار ثبت‌شده حذف می‌شود و منطق اصلی طراحی دوباره استفاده می‌شود.";
  photo.value="";
  const original=image&&!linked&&originalImage(field);
  const use=byId("projectImage");
  use.hidden=!original;
  if(original)use.textContent="استفاده از عکس طرح · "+original.name;
  byId("resetEdit").hidden=!Object.hasOwn(pending.edits,key);
}
async function readListPhoto(file){
 if(!['image/png','image/jpeg','image/webp'].includes(file.type)||file.size>8*1024*1024)throw Error('تصویر باید PNG، JPEG یا WebP و حداکثر ۸ مگابایت باشد.');
 return new Promise((resolve,reject)=>{const reader=new FileReader();reader.onload=()=>resolve(reader.result);reader.onerror=()=>reject(Error('خواندن تصویر انجام نشد.'));reader.readAsDataURL(file)});
}
byId("clearImage").onclick=()=>{
 const key=edit.dataset.key,field=pending.result.fields.find(f=>f.key===key);
 if(!field||field.type!=="image"||field.required||field.source||activeSource(field))return;
 pending.edits[key]="";refreshDesign();selectField(key);
};
byId("inheritValue").onclick=()=>{const key=edit.dataset.key,field=pending.result.fields.find(f=>f.key===key);if(!field?.fallback||field.source)return;pending.edits[key]={inherit:true};refreshDesign();selectField(key)};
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
  const available=designPhotos();
  const button=byId("designPhotos");
  button.hidden=!available.length;
  button.textContent="استفاده از عکس‌های همین بخش ("+available.length.toLocaleString("fa-IR")+")";
  const images={...result.preview.images};
  const cells=new Map(inputs().map(input=>[input.name,input.previousElementSibling]));
  const fields=result.fields.map(field=>{
    const {key,type}=field;
    const linked=activeSource(field);
    const inherited=edits[key]?.inherit===true;
    const value=inherited?"":linked?examples[linked.key]||linked.label:edits[key]??field.value;
    if(type==="image"){
      if(linked)delete images[key];
      else if(!inherited&&typeof edits[key]==="string")images[key]=value;else if(inherited)delete images[key];
    }
    const cell=cells.get(key);
    cell.textContent=inherited||field.inherited&&!Object.hasOwn(edits,key)?"از طرح اصلی":value;
    if(type==='list'&&!inherited){try{const rows=JSON.parse(value||'[]');cell.textContent=rows.length.toLocaleString('fa-IR')+' مورد قابل مدیریت'}catch{cell.textContent='فهرست نیازمند اصلاح'}}
    if(type==="image"){
      cell.dir="rtl";
      cell.title=linked?.label||field.value;
      if(images[key]){
        const thumb=document.createElement("img");
        thumb.src=images[key];
        thumb.alt=field.label;
        cell.replaceChildren(thumb);
      }else cell.textContent=linked?"":!field.value?"هنوز عکسی انتخاب نشده است":originalImage(field)?"برای انتخاب عکس طرح کلیک کنید":"تصویر در دسترس نیست";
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
    return {...field,value:type==='list'?cell.textContent:value,connected:!!linked};

  });
  byId("sampleNotice").hidden=!result.runtime&&!fields.some(f=>f.connected);
  byId("sampleNotice").textContent=result.runtime?"این نمای فیلدهاست؛ رفتار و چیدمان پویا در پیش‌نمایش کامل پروژه دیده می‌شود. پس از ذخیره، پیش‌نمایش کامل را دوباره باز کنید.":"مقادیر متصل در این نما نمونه‌اند؛ فروشگاه اطلاعات واقعی خودش را می‌خواند.";
  const selected=byId("asSlider").value==="yes"&&result.preview.slides?.[Number(byId("slideIndex").value)];
  byId("slidePreview").hidden=!selected;
  if(selected){
    const text=(tag,field)=>({tag,field,attrs:{},style:{},children:[{text:field,before:"",after:""}]});
    const tree=[{tag:"img",field:selected.image,attrs:{},style:{width:"100%",maxHeight:"390px",objectFit:"contain",display:"block"},children:[]}];
    if(selected.title||selected.alt)tree.push(text("strong",selected.title||selected.alt));
    if(selected.text)tree.push(text("p",selected.text));
    showDesign({fields,preview:{tree,images,css:""}});
  }else showDesign({fields,preview:{...result.preview,images}});
  byId("resetEdit").hidden=!Object.hasOwn(edits,edit.dataset.key);
}
byId("fields").addEventListener("focusin",event=>onFieldFocus?.(event));
byId("fields").oninput=e=>byId("editing").textContent=e.target.value;
valueInput.oninput=()=>{
  const field=pending.result.fields.find(f=>f.key===edit.dataset.key);
  pending.edits[edit.dataset.key]=field.type==="number"?
    valueInput.value.replace(/[۰-۹٠-٩]/g,d=>String(d.charCodeAt(0)&15)).trim():valueInput.value;
  refreshDesign();
};
for(const [id,type]of [['choiceValue','select'],['toggleValue','checkbox'],['numberValue','number']]){
 const control=byId(id);
 control.addEventListener(type==='number'?'input':'change',()=>{
  const key=edit.dataset.key,field=pending?.result.fields.find(field=>field.key===key);
  if(!field||field.type!==type)return;
  pending.edits[key]=type==='checkbox'?String(control.checked):control.value;
  refreshDesign();
 });
}
byId("resetEdit").onclick=()=>{
  delete pending.fixed[edit.dataset.key];
  delete pending.edits[edit.dataset.key];
  selectField(edit.dataset.key);
  refreshDesign();
};
function originalImage(field){
  if(!pending.assets||!field)return;
  const {files,directory,html}=pending.assets;
  return files.get(assetPath(field.value,directory,html,key=>files.has(key)));
}
byId("projectImage").onclick=()=>usePhoto(originalImage(pending.result.fields.find(f=>f.key===edit.dataset.key)));
photo.onchange=()=>{
  const file=photo.files[0];
  photo.value="";
  usePhoto(file);
};
function designPhotos(){
  return pending.result.fields.filter(f=>f.type==="image"&&!Object.hasOwn(pending.edits,f.key)&&!activeSource(f))
    .map(f=>[f.key,originalImage(f)]).filter(([,file])=>file);
}
byId("designPhotos").onclick=()=>usePhotos(designPhotos());
function usePhoto(file){
  if(file)usePhotos([[edit.dataset.key,file]]);
}
function usePhotos(entries){
  const current=pending;
  run(async()=>{
    const replacing=new Set(entries.map(([key])=>key));
    const others=Object.entries(current.edits).reduce((sum,[k,v])=>sum+(!replacing.has(k)&&typeof v==="string"&&v.startsWith("data:image/")&&k.startsWith("image")?Math.floor(v.split(",")[1].replace(/=+$/,"").length*3/4):0),0);
    if(others+entries.reduce((sum,[,file])=>sum+file.size,0)>8*1024*1024)
      throw Error("حجم کل تصاویر جایگزین حداکثر ۸ مگابایت است. عکس‌ها را جداگانه یا با حجم کمتر انتخاب کنید.");
    const updates={};
    for(const [key,file] of entries){
      if(!["image/jpeg","image/png","image/webp"].includes(file.type))throw Error("تصویر باید PNG، JPEG یا WebP باشد.");
      const src=await new Promise((resolve,reject)=>{
        const reader=new FileReader();
        reader.onerror=()=>reject(Error("خواندن عکس ممکن نیست."));
        reader.onload=()=>resolve(reader.result);
        reader.readAsDataURL(file);
      });
      const check=new Image();
      check.src=src;
      try{await check.decode()}catch{throw Error("فایل تصویر خوانا نیست. "+file.name)}
      updates[key]=src;
    }
    if(current!==pending)return;
    Object.assign(current.edits,updates);
    refreshDesign();
    if(!edit.hidden)selectField(edit.dataset.key);
  });
}

// Browser-selected paths only identify sibling files in this selection. The
// local server receives text, never a path for opening a file on the machine.
const folder=byId("folder"),projectCount=byId("projectCount"),filter=byId("projectFilter");
const results=byId("projectResults");
const downloadReport=byId("downloadReport");
filter.onchange=()=>{
  for(const row of results.children)row.hidden=filter.value==="missing"?!row.dataset.missing:!!filter.value&&row.dataset.status!==filter.value;
};
function reportItem(name,result,select){
  const row=document.createElement("article");
  row.dataset.status=result.status;
  const header=document.createElement("div");
  header.className="line";
  const path=document.createElement("bdi");
  path.dir="ltr";
  path.textContent=name;
  const badge=document.createElement("span");
  badge.className="tag";
  badge.textContent=statusNames[result.status];
  header.append(path,badge);
  const info=document.createElement("div");
  info.className="line";
  const note=document.createElement("small");
  const match=library?.pages.find(p=>p.kind===result.entry?.kind);
  note.textContent=result.reason||[match?pageLabel(match):"",result.entry?.label,result.count.toLocaleString("fa-IR")+" فیلد",
    result.slideCount?(result.swiper?"Swiper · ":"")+result.slideCount.toLocaleString("fa-IR")+" اسلاید قابل تبدیل":result.images?result.images.toLocaleString("fa-IR")+" تصویر":""].filter(Boolean).join(" · ");
  if(result.dependencies?.length)note.textContent+=" · با "+result.dependencies.join("، ");
  if(result.unavailable?.length){
    row.dataset.missing="yes";
    note.textContent+=" · عکس را جایگزین کنید یا پوشهٔ کامل را انتخاب کنید — "+result.unavailable.join("، ");
  }
  info.append(note);
  if(select){
    const button=document.createElement("button");
    button.type="button";
    button.textContent=result.entry?"ویرایش بخش موجود":"انتخاب برای تبدیل";
    button.onclick=()=>{if(canLeave())run(select)};
    info.append(button);
  }
  row.append(header,info);
  results.append(row);
}
byId("examples").onclick=()=>run(async()=>{
  const examples=await request("/examples");
  await inspectFiles(new Map(examples.map(({name,text})=>[name,new File([text],name)])));
});
folder.onchange=()=>run(async()=>{
  const selected=new Map();
  for(const file of folder.files){
    const parts=file.webkitRelativePath.split("/").slice(1);
    if(parts.some(part=>part.startsWith(".")||["node_modules","dist","build","out","vendor","coverage"].includes(part)))continue;
    if(/\.(?:[jt]sx|js|css|html?|vue|svelte|php)$/i.test(file.name)||
       /\.(?:jpe?g|png|webp)$/i.test(file.name))selected.set(parts.join("/"),file);
  }
  folder.value="";
  await inspectFiles(selected);
});
async function inspectFiles(selected){
  filter.hidden=downloadReport.hidden=true;
  filter.value="";
  results.replaceChildren();
  const candidates=[...selected].filter(([name])=>!/\.(?:css|png|jpe?g|webp)$/i.test(name));
  const items=[];
  for(const [index,[name,file]] of candidates.entries()){
    projectCount.textContent="بررسی فایل "+(index+1).toLocaleString("fa-IR")+" از "+candidates.length.toLocaleString("fa-IR");
    let result,sheet;
    const read=async()=>({jsx:{name:file.name,text:await file.text()},kind:byId("kind").value,
      css:sheet?{name:sheet.name,text:await sheet.text()}:undefined});
    try{
      if(!/\.(?:[jt]sx?|html?)$/i.test(file.name))throw Error("برای اتصال این نوع طرح، بخش‌های نمایشی را به React یا SDK منتقل کنید.");
      if(file.size>1048576)throw Error("حجم فایل بیش از یک مگابایت است.");
      result=await request("/inspect",await read());
      if(result.status==="css"){
        sheet=selected.get(name.slice(0,name.lastIndexOf("/")+1)+result.style);
        if(!sheet)throw Error("فایل "+result.style+" کنار کامپوننت پیدا نشد.");
        if(sheet.size+file.size>1048576)throw Error("حجم فایل‌ها بیش از یک مگابایت است.");
        result=await request("/inspect",await read());
      }
      const parts=[];
      let size=file.size+(sheet?.size??0);
      while(result.status==="parts"){
        const dir=name.slice(0,name.lastIndexOf("/")+1);
        for(const paths of result.choices){
          const matches=paths.filter(path=>selected.has(dir+path));
          if(matches.length!==1){parts.push(null);continue}
          const part=selected.get(dir+matches[0]);
          size+=part.size;
          if(size>1048576)throw Error("مجموع فایل‌ها بیش از یک مگابایت است.");
          parts.push({name:matches[0],text:await part.text()});
        }
        result=await request("/inspect",{...await read(),parts});
      }
    }catch(e){result={status:"manual",reason:e.message}}

    let select;
    if(result.status==="connected")select=async()=>{
      const data={existing:true,kind:result.entry.kind,id:result.entry.id};
      const response=await request("/review",data);
      await loadLibrary(result.entry);
      byId("location").textContent=pageSelect.selectedOptions[0].text+" · "+result.entry.label;
      present(data,response);
    };
    if(result.status==="convertible")select=async()=>{
      const input=await read();
      if(result.combined)input.jsx.text=result.combined;
      mode(false);
      choose(file.name);
      selectedAssets={files:selected,directory:name.slice(0,name.lastIndexOf("/")+1),html:/\.html?$/i.test(name)};
      files.value="";
      sample={jsx:{...input.jsx,name:/\.html?$/i.test(file.name)?"component.html":"component.tsx"},css:input.css};
      byId("selection").textContent=name+(sheet?" + "+sheet.name:"");
      title.value=file.name.replace(/\.[^.]+$/,"").slice(0,100);
      title.focus();
      title.select();
    };
    items.push({name,...result,select});
  }
  const report=projectReport(items,key=>selected.has(key));
  report.files.forEach((file,i)=>reportItem(file.name,{...items[i],...file},items[i].select));
  projectCount.textContent=report.summary||"فایل طراحی پیدا نشد. پوشهٔ دیگری انتخاب کنید.";
  filter.hidden=downloadReport.hidden=!items.length;
  downloadReport.onclick=()=>{
    const link=document.createElement("a");
    link.href=URL.createObjectURL(new Blob([JSON.stringify(report,null,2)],{type:"application/json"}));
    link.download="commerce-review.json";
    link.click();
    setTimeout(()=>URL.revokeObjectURL(link.href),1000);
  };
}

// Full storefront preview is served by a separate loopback origin. Only the
// selected document may request focus. All writes still require Studio's form.
const liveOrigin=document.querySelector('meta[name="studio-live"]').content;
const liveDialog=byId("liveDialog"),liveFrame=byId("liveFrame"),liveNote=byId("liveNote");
const liveChoice=byId("liveChoice"),liveSlug=byId("liveSlug");
let liveScope,liveResource,liveTimer,liveRun=0;
byId("fullPreview").hidden=!liveOrigin;
byId("closePreview").onclick=()=>liveDialog.close();
liveDialog.onclose=()=>{
  liveRun++;
  clearTimeout(liveTimer);
  liveFrame.removeAttribute("src");
};
byId("liveSize").onchange=()=>liveFrame.style.width=byId("liveSize").value;
function renderLive(){
  clearTimeout(liveTimer);
  liveResource=null;
  liveFrame.hidden=true;
  const [kind,key]=liveScope.split(":");
  const resource=kind==="page"?key:kind==="home"?"":liveSlug.value.trim();
  if(kind!=="home"&&(!resource||/[/\\?#]/.test(resource)||resource==="."||resource==="..")){
    liveNote.textContent=liveChoice.hidden?"نمونهٔ منتشرشده پیدا نشد. نشانی کوتاه را وارد کنید یا ابتدا از پنل یک مورد منتشر کنید.":"نشانی کوتاه معتبر وارد کنید.";
    return;
  }
  liveResource="design-"+kind+":"+resource;
  const path=kind==="home"?"/":"/"+(kind==="page"?"pages":kind)+"/"+encodeURIComponent(resource);
  liveNote.textContent="در حال دریافت پیش‌نمایش…";
  liveFrame.hidden=false;
  liveTimer=setTimeout(()=>{
    liveNote.textContent="پیش‌نمایش هنوز آماده نیست. اتصال به فروشگاه و نشانی را بررسی کنید.";
  },25000);
  liveFrame.src=liveOrigin+path;
}
liveChoice.onchange=()=>{
  liveSlug.value=liveChoice.value;
  renderLive();
};
byId("loadPreview").onclick=renderLive;
byId("fullPreview").onclick=async()=>{
  if(!canLeave())return;
  invalidate();
  const runId=++liveRun;
  liveScope=pageSelect.value;
  liveResource=null;
  const needsItem=["category","product"].includes(liveScope);
  byId("liveTitle").textContent=pageSelect.selectedOptions[0].text;
  byId("liveControls").hidden=!needsItem;
  liveChoice.replaceChildren();
  liveSlug.value="";
  liveFrame.hidden=true;
  liveDialog.showModal();
  liveNote.textContent="در حال اتصال به فروشگاه محلی…";
  try{
    const options=await request("/choices",{kind:liveScope});
    if(runId!==liveRun)return;
    if(needsItem){
      liveChoice.replaceChildren(...options.map(o=>new Option(o.name||o.slug,o.slug)));
      liveChoice.hidden=!options.length;
      liveSlug.value=liveChoice.value;
    }
    renderLive();
  }catch(e){if(runId===liveRun)liveNote.textContent=e.message}
};
window.addEventListener("message",e=>{
  if(!liveDialog.open||!liveResource||e.origin!==liveOrigin||e.source!==liveFrame.contentWindow||
    e.data?.resourceId!==liveResource||liveScope!==pageSelect.value)return;
  if(e.data.type==="commerce:studio-ready"){
    clearTimeout(liveTimer);
    liveNote.textContent="روی متن یا عکس بخش موردنظر بزنید. پیش‌نمایش از آخرین ذخیرهٔ محلی استفاده می‌کند.";
    return;
  }
  if(e.data.type==="commerce:select-store"){
    const labels={brand:"نام و لوگو",menu:"منوی بالا",footer:"پیوندهای پایین سایت",contact:"اطلاعات تماس",seal:"اینماد",announcement:"اطلاعیه"};
    if(Object.hasOwn(labels,e.data.area))liveNote.textContent="برای تغییر "+labels[e.data.area]+" در پنل مدیریت، «تصاویر و متن قالب» و سپس «پیش‌نمایش» را باز کنید و روی همین قسمت بزنید. این تغییر در همهٔ صفحه‌ها نمایش داده می‌شود.";
    return;
  }
  if(e.data.type!=="commerce:select-section")return;
  const entry=entries.find(item=>item.id===e.data.id);
  if(!entry||entry.hidden)return;
  if(!entry.editable){
    liveNote.textContent=entry.type==="product-main"?"برای تغییر عکس، قیمت و موجودی، محصول را در پنل مدیریت باز کنید.":"این بخش در پنل مدیریت قابل بررسی است.";
    return;
  }
  liveDialog.close();
  sections.value=entry.id;
  sectionInfo();
  let input;
  run(async()=>{
    const data={existing:true,kind:entry.kind,id:entry.id};
    const result=await request("/review",data);
    byId("location").textContent=pageSelect.selectedOptions[0].text+" · "+entry.label;
    present(data,result);
    const key=result.slider?result.fields.find(field=>
      field.blockId===e.data.blockId&&field.blockField===e.data.blockField)?.key:e.data.field;
    input=inputs().find(i=>i.name===key);
    if(result.fields.some(field=>field.key===key&&field.type==='list')){
      selectField(key);
      if(typeof e.data.rowId==='string'&&typeof e.data.itemField==='string'){
        const cell=[...byId('listEditor').querySelectorAll('[data-row-id][data-item-field]')].find(node=>node.dataset.rowId===e.data.rowId&&node.dataset.itemField===e.data.itemField);
        if(cell)input=cell;
      }
    }
  }).then(()=>{
    if(input?.isConnected){
      input.focus({preventScroll:true});
      edit.scrollIntoView({block:"nearest"});
    }
  });
});

function resetTransfer(){
  byId("transfer").hidden=pageSelect.value==="page";
  byId("transferRows").replaceChildren();
  byId("transferNote").textContent="";
  byId("saveTransfer").hidden=true;
  byId("saveTransfer").onclick=null;
}
byId("oldTheme").onchange=()=>{
  const files=Array.from(byId("oldTheme").files);
  byId("oldTheme").value="";
  if(!files.length)return;
  resetTransfer();
  run(async()=>{
    const scope=pageSelect.value;
    const named=scope.startsWith("page:");
    async function read(name){
      const file=files.find(f=>f.webkitRelativePath.split("/").slice(1).join("/")==="theme/"+name+".json");
      if(!file||file.size>8*1024*1024)throw Error("پوشهٔ اصلی کیت قبلی را انتخاب کنید. فایل theme/"+name+".json پیدا نشد یا بیش از حد بزرگ است.");
      try{return JSON.parse(await file.text())}catch{throw Error("فایل "+name+".json خوانا نیست.")}
    }
    const manifest=await read("manifest"),pages=await read(named?"content-pages":"pages");
    const key=named?scope.slice(5):scope;
    if(!Object.hasOwn(pages,key))throw Error("این صفحه در نسخهٔ قبلی با همین نشانی پیدا نشد.");
    const input={scope,revision:library.revision,previous:{manifest,document:pages[key]}};
    const plan=await request("/transfer",input);
    const note=byId("transferNote"),save=byId("saveTransfer"),rows=byId("transferRows");
    const summary=manifest.label+" · "+manifest.version+" | "+plan.retained.toLocaleString("fa-IR")+" اتصال حفظ شده";
    note.textContent=summary;
    if(!plan.rows.length){note.textContent+=plan.issues?.length?" · انتقال سازگار نیست: "+plan.issues.join(" · "):" · اتصال تازه‌ای لازم نیست؛ پذیرش عملی نسخه همچنان لازم است.";return}
    const controls=plan.rows.map(row=>{
      const label=document.createElement("label"),select=document.createElement("select");
      label.textContent=row.name;
      select.add(new Option("مقصد را انتخاب کنید",""));
      for(const target of plan.targets){
        if(target.type===row.type)select.add(new Option(target.name+(row.suggest===target.id?" · پیشنهادی":""),target.id));
      }
      if(select.length===1)select.options[0].text="مقصد سازگار ندارد";
      select.value=row.suggest;
      label.append(select);
      if(row.type==='list'){
        const columns=document.createElement('div');label.append(columns);select.columnControls=[];
        select.drawColumns=()=>{
          columns.replaceChildren();select.columnControls=[];
          const target=plan.targets.find(target=>target.id===select.value);if(!target)return;
          for(const field of row.item_fields??[]){
            const group=document.createElement('label'),choice=document.createElement('select');group.textContent='ستون '+field.label;
            choice.add(new Option('ستون مقصد را انتخاب کنید',''));
            const family=type=>type==='textarea'?'text':type;
            for(const next of target.item_fields??[])if(family(next.type)===family(field.type))choice.add(new Option(next.label,next.key));
            if([...choice.options].some(option=>option.value===field.key))choice.value=field.key;
            choice.columnKey=field.key;choice.onchange=update;select.columnControls.push(choice);group.append(choice);columns.append(group);
          }
        };
        select.drawColumns();
      }
      rows.append(label);
      return select;
    });
    function update(){
      const values=controls.map(c=>c.value).filter(Boolean);
      const missing=controls.length-values.length;
      const duplicate=new Set(values).size!==values.length;
      const incompleteColumns=controls.some(control=>control.columnControls?.some(column=>!column.value));
      const duplicateColumns=controls.some(control=>{const values=(control.columnControls??[]).map(column=>column.value).filter(Boolean);return new Set(values).size!==values.length});
      save.disabled=duplicate||!!missing||incompleteColumns||duplicateColumns;
      note.textContent=summary+" · "+(incompleteColumns||duplicateColumns?"برای هر ستون فهرست، یک مقصد سازگار و متفاوت انتخاب کنید.":duplicate?"برای هر مقدار یک مقصد متفاوت انتخاب کنید.":missing?
        missing.toLocaleString("fa-IR")+" مقصد مشخص نشده است. در صورت نبود مقصد، ابتدا فیلد سازگار به قالب اضافه کنید.":
        "پیشنهادها را بررسی کنید و در صورت نیاز مقصد را تغییر دهید.");
    }
    controls.forEach(c=>c.onchange=()=>{c.drawColumns?.();update()});
    update();
    save.hidden=false;
    save.onclick=()=>run(async()=>{
      if(!canLeave())return;
      const choices=controls.map((c,i)=>({from:plan.rows[i].id,to:c.value,...(c.columnControls?{item_map:Object.fromEntries(c.columnControls.map(column=>[column.columnKey,column.value]))}:{})}));
      const updated=await request("/transfer",{...input,choices});
      finishOperation(updated,{kind:scope,id:sections.value},"اتصال‌ها در قالب محلی ذخیره شد. پیش از فعال‌سازی، گزارش انتقال محتوا را در پنل بررسی کنید.");
      byId("transfer").open=false;
    });
  });
};
