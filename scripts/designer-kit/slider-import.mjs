// Only inspect the converter's validated tree. Never load a designer's module.
export function detectSlides(tree,fields,settings){
  let rows=tree;
  let marked=false;
  while(rows.length===1){
    const wrapper=rows[0];
    if(!["div","section","ul","ol","article","aside","header","figure"].includes(wrapper.tag))return;
    if(/slider|slides|carousel|swiper|slideshow|splide|glide/i.test([wrapper.attrs.className,wrapper.attrs.id,wrapper.attrs["aria-roledescription"]].join(" ")))marked=true;
    rows=wrapper.children;
  }
  if(rows.length<2||rows.length>30)return;
  const seen=new Set(),blocks=[],keys=[];
  for(const row of rows){
    const block={id:"slide-"+(blocks.length+1),title:"",text:""};
    const parts=new Set(),rowKeys={};
    function take(part,key){
      if(!key||parts.has(part)||seen.has(key))return false;
      const value=settings[key];
      if(typeof value!=="string"||value.includes("{{"))return false;
      parts.add(part);
      seen.add(key);
      block[part]=value;
      rowKeys[part]=key;
      return true;
    }
    function visit(node,parent){
      if(node.text){
        if(parent==="p"||parent==="figcaption")return take("text",node.text);
        return take("title",node.text);
      }
      if(node.tag==="img")return take("image",node.field)&&(!node.altField||take("alt",node.altField));
      if(node.tag==="a"&&!take("href",node.field))return false;
      if(["picture","source","br"].includes(node.tag)||node.background||node.backgrounds)return false;
      return node.children.every(child=>visit(child,node.tag));
    }
    if(!visit(row)||!block.image)return;
    if(block.alt){
      if(block.title&&block.alt!==block.title)return;
      block.title=block.alt;
      delete block.alt;
    }
    keys.push(rowKeys);
    blocks.push(block);
  }
  if(fields.some(f=>!seen.has(f.key)))return;
  return {blocks,marked,keys};
}

export function slideEditor(section){
  const fields=[],tree=[],destinations=new Map();
  section.blocks?.forEach((item,index)=>{
    const children=[];
    for(const [part,type,label,tag] of [
      ["image","image","تصویر","img"],["title","text","عنوان","strong"],
      ["text","textarea","متن","p"],["href","url","لینک","a"]
    ]){
      const key="slide"+(index+1)+"_"+part;
      fields.push({key,type,blockId:item.id,blockField:part,label:"اسلاید "+(index+1).toLocaleString("fa-IR")+" · "+label,value:item[part]||""});
      destinations.set(key,{item,part});
      children.push({tag,field:key,attrs:{},style:{},placeholder:label,
        children:part==="image"?[]:[{text:key,before:"",after:""}]});
    }
    tree.push({tag:"article",attrs:{},style:{},children});
  });
  return {fields,preview:{tree,css:"body{display:grid;grid-template-columns:repeat(auto-fit,minmax(230px,1fr));gap:16px}article>*{display:block;min-height:32px;overflow-wrap:anywhere}img{height:150px;object-fit:contain}"},
    update(values){
      for(const [key,value] of Object.entries(values)){
        const {item,part}=destinations.get(key);
        item[part]=value;
      }
    }};
}

// Generate only from the already allowlisted tree. Compare every row after
// replacing its content with bindings, so a different design is never dropped.
export function repeatedLayout(tree,candidate,id,external){
  if(!candidate)return;
  const containers=[];
  let rows=tree;
  while(rows.length===1){
    containers.push(rows[0]);
    rows=rows[0].children;
  }
  if(!containers.length)return;
  function attrs(node){
    const fixed=Object.entries(node.attrs).filter(([key])=>
      !(node.tag==="img"&&["alt","src"].includes(key))&&!(node.tag==="a"&&key==="href"));
    fixed.sort(([a],[b])=>a.localeCompare(b));
    return fixed.map(([key,value])=>" "+key+"={"+JSON.stringify(value)+"}").join("")+
      (node.attrs.className?' data-commerce-style="'+id+'"':"");
  }
  function template(row,keys){
    if(row.tag==="img")return;
    let valid=true;
    function render(node){
      if(node.text){
        const part=node.text===keys.title?"title":"text";
        return (node.before?" ":"")+"{item."+part+"}"+(node.after?" ":"");
      }
      if(node.attrs.id)valid=false;
      const tag=node.widget||node.tag;
      let props=attrs(node);
      if(node===row)props+=' key={item.id} data-commerce-block={item.id}';
      if(tag==="img"){
        const alt=node.altField?"{item.title}":'""';
        const img='<img'+props+' data-commerce-block-field="image" src={safeURL(item.image || "")} alt='+alt+' />';
        if(keys.href)return img;
        return '{safeURL(item.href || "") ? <a data-commerce-block-field="href" href={safeURL(item.href || "")}>'+img+'</a> : '+img+'}';
      }
      if(tag==="a")props+=' href={safeURL(item.href || "") || undefined}';
      const text=node.children.find(child=>child.text);
      if(text)props+=' data-commerce-block-field="'+(text.text===keys.title?"title":"text")+'"';
      else if(tag==="a")props+=' data-commerce-block-field="href"';
      let body=node.children.map(render).join("");
      if(node===row){
        if(!keys.title&&!keys.alt)body+='{item.title && <strong data-commerce-block-field="title">{item.title}</strong>}';
        if(!keys.text)body+='{item.text && <p data-commerce-block-field="text">{item.text}</p>}';
      }
      return "<"+tag+props+">"+body+"</"+tag+">";
    }
    const result=render(row);
    return valid?result:undefined;
  }
  const first=template(rows[0],candidate.keys[0]);
  if(!first||rows.some((row,i)=>template(row,candidate.keys[i])!==first))return;
  let jsx="{section.blocks?.map(item => ("+first+"))}";
  for(const node of containers.reverse()){
    const tag=node.widget||node.tag;
    jsx="<"+tag+attrs(node)+(tag==="Swiper"?external.attributes:"")+">"+jsx+"</"+tag+">";
  }
  return jsx;
}
