if(process.argv[2]==="--attached"){
 const {attachmentReport}=await import("./attachment-report.mjs");
 const report=attachmentReport(process.argv[3]);console.log(JSON.stringify(report,null,2));
}else{
const {lstatSync,existsSync, readFileSync, readdirSync}=await import("node:fs");
const {join}=await import("node:path");
const {default:ts}=await import("typescript");
const {default:postcss}=await import("postcss");

if(process.argv[2]==="--project"){
  const folder=process.argv[3],kind=process.argv[4]||"home";
  if(!folder||!["home","product","category","page"].includes(kind))throw Error("commerce:scan -- --project PATH [home|product|category|page]");
  const {inspectProject}=await import("./project-review.mjs");
  const {convert}=await import("./conversion.mjs");
  const {randomUUID}=await import("node:crypto");
  const items=inspectProject(folder,kind,({file,kind,sourceText})=>{
    return convert({file,kind,sourceText,id:"review-"+randomUUID(),label:"بررسی طرح"});
  });
  const {projectReport,statusNames}=await import("./project-report.mjs");
  const report=projectReport(items,key=>{
    if(!/\.(?:png|jpe?g|webp)$/i.test(key))return false;
    let current=folder;
    for(const segment of key.split("/")){
      current=join(current,segment);
      const info=lstatSync(current,{throwIfNoEntry:false});
      if(!info||info.isSymbolicLink())return false;
    }
    return lstatSync(current).isFile();
  });
  if(process.argv[5]==="--json")console.log(JSON.stringify(report,null,2));
  else{
    console.table(report.files.map(item=>({فایل:item.name,وضعیت:statusNames[item.status],فیلد:item.count??"—",راهنما:item.reason??item.dependencies?.join("، ")??"",تصاویر_ناموجود:item.unavailable.join("، ")})));
    console.log(report.summary);
  }
  if(!items.length){console.error("فایل طراحی پیدا نشد.");process.exitCode=1}
}else{

let files = 0, markers = 0, findings = 0;
function inspect(path) {
  files++;
  if(path.endsWith(".css")){
    const css=postcss.parse(readFileSync(path,"utf8"),{from:path});
    css.walkDecls(/^background(-image)?$/i,decl=>{
      if(!/url\s*\(/i.test(decl.value))return;
      findings++;
      console.log(path+":"+decl.source.start.line,"تصویر پس‌زمینه ثابت",decl.parent.selector);
    });
    return;
  }
  const source = ts.createSourceFile(path, readFileSync(path, "utf8"), ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  function flag(node, reason) {
    findings++;
    const {line} = source.getLineAndCharacterOfPosition(node.getStart(source));
    console.log(path + ":" + (line + 1), reason);
  }
  function visit(node) {
    if (ts.isJsxSelfClosingElement(node) || ts.isJsxOpeningElement(node)) {
      const tag = node.tagName.getText(source);
      const attrs = node.attributes.properties.filter(ts.isJsxAttribute);
      const marker = attrs.find(attr => attr.name.getText(source) === "data-commerce-field" || attr.name.getText(source)==="data-commerce-background" ||
        (["EditableImage","EditableText","EditableLink","EditableSource"].includes(tag) && attr.name.getText(source)==="field"));
      if (marker) markers++;
      for (const attr of attrs) {
        const name = attr.name.getText(source);

        const value = attr.initializer;
        const expr = value && ts.isJsxExpression(value) ? value.expression : value;
        if(name==="style" && expr && ts.isObjectLiteralExpression(expr)){
          for(const prop of expr.properties){
            if(!ts.isPropertyAssignment(prop)||!["backgroundImage","background"].includes(prop.name.text))continue;
            if(ts.isStringLiteralLike(prop.initializer)&&/url\(/i.test(prop.initializer.text))flag(prop,"تصویر پس‌زمینه ثابت");
            else if(!marker&&prop.name.text==="backgroundImage")flag(prop,"پس‌زمینه بدون نشانگر ویرایش مستقیم");
          }
        }
        if (!["src", "srcSet", "href", "poster"].includes(name)) continue;
        if (expr && ts.isStringLiteralLike(expr)) flag(attr, name==="href" ? "لینک ثابت" : "رسانه ثابت");
        else if (!marker && ["img","Image","video","source"].includes(tag)) flag(attr, "رسانه بدون نشانگر ویرایش مستقیم");
      }
    }
    if (ts.isJsxText(node) && node.text.trim() && ts.isJsxElement(node.parent) &&
        /^(h[1-6]|p|a|button)$/.test(node.parent.openingElement.tagName.getText(source))) flag(node, "متن ثابت");
    ts.forEachChild(node, visit);
  }
  visit(source);
}
function walk(dir) {
  for (const entry of readdirSync(dir, {withFileTypes:true})) {
    const path = join(dir,entry.name);
    if (entry.isDirectory() && !["node_modules",".next",".git"].includes(entry.name)) walk(path);
    if (entry.isFile() && /\.(?:[jt]sx|css)$/.test(path)) inspect(path);
  }
}
const roots = existsSync("theme") && !process.argv.includes("--all")
  ? ["theme"] : ["theme","components","app","src"];
for (const dir of roots) if (existsSync(dir)) walk(dir);
console.log("فایل‌های بررسی‌شده",files,"نشانگرها",markers,"موارد نیازمند بررسی",findings);
console.log("این گزارش پیشنهادی است. اتصال فیلدها و ذخیره تغییرات را در پیش‌نمایش بررسی کنید.");
if (!files) process.exitCode = 1;

}

}
