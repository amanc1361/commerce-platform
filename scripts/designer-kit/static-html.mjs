import {parse} from "parse5";

// Treat HTML as data. Only emit known tag names, safe attribute names and
// quoted string expressions for the existing static JSX validator.
export function htmlComponent(text){
  let problem;
  const document=parse(text,{sourceCodeLocationInfo:true,onParseError:error=>{
    if(error.code!=="missing-doctype")problem??=error;
  }});
  if(problem)throw Error("خط "+problem.startLine+"، ساختار HTML معتبر نیست ("+problem.code+").");
  const html=document.childNodes.find(node=>node.tagName==="html");
  let sheet;
  function fail(node,reason){
    throw Error("خط "+(node.sourceCodeLocation?.startLine??1)+"، "+reason);
  }
  function attributes(node,allowed){
    const attrs={};
    for(const {name,value} of node.attrs){
      if(!allowed.test(name))fail(node,"ویژگی "+name+" به اتصال دستی نیاز دارد.");
      attrs[name]=value;
    }
    return attrs;
  }
  function render(node,depth=0){
    if(depth>60)fail(node,"تعداد لایه‌های تو‌در‌تو بیش از حد است.");
    if(node.nodeName==="#comment")return "";
    if(node.nodeName==="#text"){
      const value=node.value.replace(/[ \t\r\n\f]+/g," ");
      return value===" "?" ":"{"+JSON.stringify(value)+"}";
    }
    const tag=node.tagName;
    if(tag==="link"){
      const {rel,href}=attributes(node,/^(rel|href)$/);
      if(sheet||rel!=="stylesheet"||!href||! /^(?:\.\/)?[\w-]+\.css$/.test(href))
        fail(node,"فقط یک فایل CSS کنار طرح پشتیبانی می‌شود.");
      sheet=href.replace(/^\.\//,"");
      return "";
    }
    if(!/^(h[1-6]|p|strong|span|small|em|b|li|div|article|header|footer|section|aside|nav|ul|ol|a|img|picture|source|figure|figcaption|br|main|body)$/.test(tag))
      fail(node,"عنصر "+tag+" به اتصال دستی نیاز دارد.");
    const attrs=attributes(node,/^(class|id|dir|lang|title|aria-[a-z-]+|href|src|srcset|media|type|alt|width|height|loading)$/);
    const props=Object.entries(attrs).map(([name,value])=>{
      const key=name==="class"?"className":name==="srcset"?"srcSet":name;
      return " "+key+"={"+JSON.stringify(value)+"}";
    }).join("");
    const name=tag==="main"||tag==="body"?"div":tag;
    if(["br","img","source"].includes(tag))return "<"+name+props+" />";
    const children=node.childNodes.map(n=>render(n,depth+1)).join("");
    if(tag==="body"&&!props)return children;
    return "<"+name+props+">"+children+"</"+name+">";
  }
  const global=attributes(html,/^(lang|dir)$/);
  const head=html.childNodes.find(node=>node.tagName==="head");
  if(!head)fail(html,"ساختار صفحه پشتیبانی نمی‌شود.");
  for(const node of head.childNodes){
    if(node.nodeName==="#comment"||node.nodeName==="#text"||node.tagName==="title")continue;
    if(node.tagName==="meta"){
      attributes(node,/^(name|content|charset)$/);
      continue;
    }
    if(node.tagName!=="link")fail(node,"عنصر "+node.tagName+" در سرصفحه به بررسی دستی نیاز دارد.");
    render(node);
  }
  const body=html.childNodes.find(node=>node.tagName==="body");
  if(!body)fail(html,"بدنهٔ صفحه پیدا نشد.");
  for(const [name,value] of Object.entries(global)){
    if(!body.attrs.some(attr=>attr.name===name))body.attrs.push({name,value});
  }
  const markup=render(body).trim();
  return (sheet?'import "./'+sheet+'";\n':"")+"export default () => (<>"+markup+"</>);";
}
