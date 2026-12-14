// Create three disposable standalone projects from a source kit. No customer files are used.
import {randomBytes} from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import {execFileSync} from "node:child_process";
const archive=path.resolve(process.argv[2]),out=path.resolve(process.argv[3]);
if(!/^commerce-three-[a-z0-9-]+$/.test(path.basename(out)))throw Error("Choose a new commerce-three-… directory");
fs.mkdirSync(out,{mode:0o700});
const env=["ADMIN_PORT=45919","API_PORT=45920","FRONTEND_ORIGIN=http://localhost:45922",
  "BACKEND_IMAGE=commerce-frontend-backend:devbox-local","ADMIN_IMAGE=commerce-frontend-admin:devbox-local"];
for(const key of ["ACCESS_SECRET","REFRESH_SECRET","ENCRYPTION_KEY","DB_PASSWORD","ADMIN_PASSWORD"])
  env.push(key+"="+randomBytes(key.endsWith("PASSWORD")?24:32).toString("hex"));
fs.writeFileSync(path.join(out,".env"),env.join("\n")+"\n",{mode:0o600,flag:"wx"});
const designs=[
  ["atelier","پوشاک","html",'<section class="atelier"><h2>پوشاک بهاره</h2><figure><img src="/assets/commerce-mark.svg" alt="پوشاک"/></figure><a href="/shop">مشاهدهٔ مجموعه</a></section>'],
  ["appliance","لوازم خانگی","jsx",'<article className="appliance"><h2>آشپزخانه</h2><img src="/assets/commerce-mark.svg" alt="خانه"/><ul><li>ارسال</li><li>گارانتی</li></ul></article>'],
  ["books","کتاب","tsx",'import Image from "next/image"; export default ()=><aside className="books"><h2>کتاب‌های تازه</h2><Image src="/assets/commerce-mark.svg" alt="کتاب" width={80} height={80}/><p>پیشنهاد هفته</p></aside>']
];
for(const [id,title,ext,source] of designs){
 const cwd=path.join(out,id);
 fs.mkdirSync(cwd);
 const run=(cmd,...args)=>execFileSync(cmd,args,{cwd,stdio:"inherit",env:{...process.env,NEXT_TELEMETRY_DISABLED:"1"}});
 run("unzip","-q",archive);
 run("npm","ci","--ignore-scripts","--no-audit");
 run("node","scripts/init.mjs","--id",id,"--name",title);
 const file="design."+ext;
 fs.writeFileSync(path.join(cwd,file),source);
 run("node","scripts/convert.mjs",file,id,title,"page","--apply");
 run("npm","run","commerce:check");
 run("npm","run","build");
 console.log("Built",id);
}
