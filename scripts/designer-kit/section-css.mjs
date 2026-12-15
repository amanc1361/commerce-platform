import fs from "node:fs";
import path from "node:path";
import postcss from "postcss";

// A dedicated stylesheet is copied into the generated section. The designer's
// original CSS and every other section keep their existing selectors.
export function mediaLabel(condition){
  if(!condition)return "پیش‌فرض";
  const width=condition.match(/^\(\s*(max|min)-width\s*:\s*(\d+)px\s*\)$/i);
  if(!width)return condition;
  const pixels=Number(width[2]).toLocaleString("fa-IR");
  return width[1].toLowerCase()==="max"?"تا عرض "+pixels+" پیکسل":"از عرض "+pixels+" پیکسل";
}

export function sectionCSS(file,importPath,id,bind){
  const filename=path.resolve(path.dirname(file),importPath);
  if(!fs.existsSync(filename)||!fs.lstatSync(filename).isFile())throw Error("فایل سبک بخش پیدا نشد: "+importPath);
  const root=postcss.parse(fs.readFileSync(filename,"utf8"),{from:filename});
  const classes=new Map();
  const classNames=new Map();
  const variable="--commerce-"+id+"-field";
  function fail(node,reason){
    throw Error(importPath+":"+node.source.start.line+" — "+reason+" هیچ تغییری ثبت نشد.");
  }
  const animations=new Map();
  root.walkAtRules(at=>{
    if(at.name==="keyframes"&&at.parent===root&&at.nodes&&/^[a-zA-Z_][\w-]*$/.test(at.params)){
      const name=at.params;
      if(animations.has(name)||/^(none|initial|inherit|unset|revert|linear|infinite|ease.*|step.*|alternate.*|reverse|normal|both|backwards|forwards|running|paused)$/i.test(name))
        fail(at,"نام حرکت تکراری یا رزروشده است.");
      at.params="commerce-"+id+"-"+name;
      animations.set(name,at.params);
      return;
    }
    if(at.name!=="media"||at.parent!==root||!at.nodes)fail(at,"فقط قواعد رسانه‌ای مستقل پشتیبانی می‌شوند.");
  });
  root.walkRules(rule=>{
    if(rule.parent.type==="atrule"&&rule.parent.name==="keyframes"){
      if(!rule.selectors.every(s=>/^(?:from|to|(?:100|\d{1,2})(?:\.\d+)?%)$/.test(s)&&!(parseFloat(s)>100)))fail(rule,"درصد حرکت معتبر نیست.");
      return;
    }
    const match=rule.selector.match(/^\.([a-zA-Z_][\w-]*)(?::(?:hover|focus-visible|focus-within|active|first-child|last-child))?$/);
    if(!match||rule.parent.type==="rule")fail(rule,"برای هر عنصر یک انتخابگر کلاس ساده بنویسید.");
    const name=match[1];
    classNames.set(rule,name);
    const group=classes.get(name)??{rule,keys:[],matched:false};
    classes.set(name,group);
    rule.selector+=':where([data-commerce-style="'+id+'"])';
  });
  // Snapshot declarations before adding markers so that the walk never visits its own output.
  const declarations=[];
  root.walkDecls(decl=>declarations.push(decl));
  for(const decl of declarations){
    const rule=decl.parent;
    if(rule.type!=="rule"||decl.prop.startsWith("--commerce-"))fail(decl,"محل تعریف ویژگی معتبر نیست.");
    const prop=decl.prop.toLowerCase();
    const raw=decl.value;
    if(animations.size&&(prop==="animation"||prop==="animation-name")){
      if(!/^[a-z0-9_.,% ()+-]+$/i.test(raw)||/url\s*\(|var\s*\(/i.test(raw))fail(decl,"برای حرکت، نام و زمان ثابت انتخاب کنید.");
      decl.value=raw.replace(/(?<![a-z0-9_.-])[a-z_][a-z0-9_-]*(?![a-z0-9_(.-])/gi,name=>animations.get(name)||name);
    }
    if(/image-set\s*\(|\\/i.test(raw))fail(decl,"هر پس‌زمینه باید یک نشانی ثابت داشته باشد.");
    if(!["background","background-image"].includes(prop)){
      if(/url\s*\(/i.test(raw))fail(decl,"تصویر خارج از پس‌زمینه نیاز به اتصال دستی دارد.");
      continue;
    }
    const matches=[...raw.matchAll(/url\(\s*(?:"([^"]+)"|'([^']+)'|([^()\s'"]+))\s*\)/gi)];
    if(matches.length>1||matches.length!==(raw.match(/url\s*\(/gi)||[]).length)
      fail(decl,"در هر قاعده فقط یک تصویر پس‌زمینه پشتیبانی می‌شود.");
    let key="none";
    if(matches.length){
      const [match]=matches;
      const name=classNames.get(rule);
      if(!name)fail(decl,"تصویر پس‌زمینه در مراحل حرکت به اتصال دستی نیاز دارد.");
      const media=rule.parent.type==="atrule"?rule.parent.params:"";
      const label="تصویر پس‌زمینه "+mediaLabel(media);
      key=bind("image",label,match[1]||match[2]||match[3]);
      classes.get(name).keys.push(key);
      decl.value=raw.replace(match[0],"var(--commerce-"+id+"-"+key+")");
    }
    decl.cloneAfter({prop:variable,value:key});
  }
  root.prepend(postcss.rule({selector:':where([data-commerce-style="'+id+'"])'}).append({prop:variable,value:"none"}));
  return {
    attributes(className,tag,style,node,failJSX,view){
      const groups=[...new Set(className.split(/\s+/))].map(name=>classes.get(name)).filter(Boolean);
      if(!groups.length)return "";
      for(const group of groups)group.matched=true;
      const scope=' data-commerce-style="'+id+'"';
      const keys=groups.flatMap(group=>group.keys);
      if(!keys.length)return scope;
      if(style||!/^(div|section|article|header|footer|aside|figure|nav)$/.test(tag))
        failJSX(node,"تصویر پس‌زمینه را روی یک ظرف بدون پس‌زمینهٔ درون‌خطی قرار دهید.");
      if(view)view.backgrounds=keys;
      const props=keys.map(key=>'"--commerce-'+id+'-'+key+'":editableBackground(section,context,"'+key+'")');
      return scope+' data-commerce-background="'+variable+'" style={{'+props.join(",")+'} as React.CSSProperties}';
    },
    finish(){
      for(const [name,group] of classes)if(!group.matched)fail(group.rule,"کلاس "+name+" در بخش پیدا نشد.");
      return root.toString();
    }
  };
}
