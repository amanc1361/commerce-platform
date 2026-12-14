// Extract the upgrade ZIP next to the v7 project's package.json. Run with Node 24.
import fs from "node:fs";
import path from "node:path";
import {fileURLToPath} from "node:url";
import {createHash} from "node:crypto";

const root=path.dirname(fileURLToPath(import.meta.url));
const read=file=>fs.readFileSync(path.join(root,file));
const digest=bytes=>"sha512-"+createHash("sha512").update(bytes).digest("base64");
const payload=JSON.parse(read("studio-v8-payload.json"));
const changes=[];
let updateLock=false;
const ownedFiles=["scripts/studio.js","scripts/studio.mjs","scripts/studio.html"];
const lockName="package-lock.json";
const lockFile=read(lockName);
const lock=JSON.parse(lockFile);
for(const name of ["next-storefront","storefront-contract"]){
  const filename="vendor/commerce-"+name+"-0.2.0.tgz";
  const entry=lock.packages?.["node_modules/@commerce/"+name];
  const {before,after}=payload[filename];
  if(!entry||entry.resolved!=="file:"+filename||![before,after].includes(entry.integrity)){
    throw Error("وابستگی پروژه با کیت ۷ سازگار نیست. "+name);
  }
  if(entry.integrity!==after)updateLock=true;
  entry.integrity=after;
  ownedFiles.push(filename);
}
for(const file of [...ownedFiles,lockName]){
  const target=path.join(root,file);
  if(!fs.lstatSync(target).isFile()||fs.realpathSync(target)!==target)throw Error("مسیر فایل معتبر نیست. "+file);
  const old=read(file);
  if(file===lockName){
    if(updateLock)changes.push({target,old,next:Buffer.from(JSON.stringify(lock,null,2)+"\n")});
    continue;
  }
  const {before,after,data}=payload[file];
  const next=Buffer.from(data,"base64");
  if(digest(next)!==after)throw Error("بستهٔ ارتقا ناقص است. "+file);
  if(digest(old)===after)continue;
  if(digest(old)!==before)throw Error("این فایل تغییر کرده است. ارتقا انجام نشد. "+file);
  changes.push({target,old,next});
}
const written=[];
try{
  for(const item of changes){
    written.push(item);
    fs.writeFileSync(item.target,item.next);
  }
}catch(error){
  for(const {target,old} of written.reverse())fs.writeFileSync(target,old);
  throw error;
}
console.log(changes.length?"فایل‌های ابزار طراحی به نسخهٔ ۸ ارتقا یافتند.":"فایل‌های نسخهٔ ۸ از قبل موجودند.");
console.log("برای نصب کتابخانه‌ها و شروع استودیو، به ترتیب اجرا کنید.");
console.log("npm run commerce:setup\nnpm run commerce:studio");
