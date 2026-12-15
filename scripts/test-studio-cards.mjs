// Run from the repository root with an extracted designer kit after npm ci.
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import {spawn,execFileSync} from "node:child_process";
import {createRequire} from "node:module";
import {once} from "node:events";
const {chromium}=createRequire(path.resolve("admin/package.json"))("playwright");
const kit=path.resolve(process.argv[2]);
const root=fs.mkdtempSync(path.join(kit,".studio-test-"));
let server,browser;
try{
  for(const name of ["theme","scripts","public","app"])fs.cpSync(path.join(kit,name),path.join(root,name),{recursive:true});
  server=spawn(process.execPath,["scripts/studio.mjs"],{cwd:root,stdio:["ignore","pipe","inherit"]});
  const [line]=await once(server.stdout,"data",{signal:AbortSignal.timeout(10000)});
  const url=line.toString().match(/http:\/\/127\.0\.0\.1:\d+/)[0];
  assert.equal((await fetch(url+"/apply",{method:"POST"})).status,403);
  browser=await chromium.launch({executablePath:process.env.PLAYWRIGHT_CHROME_PATH});
  const page=await browser.newPage({viewport:{width:1280,height:940}});
  const failures=[];
  await page.route("https://**/*",route=>{
    failures.push("External request: "+route.request().url());
    return route.abort();
  });
  page.on("pageerror",error=>failures.push(error.message));
  page.setDefaultTimeout(5000);
  const theme=name=>path.join(root,"theme",name);
  const snapshot=()=>fs.readdirSync(theme("")).map(name=>[name,fs.readFileSync(theme(name),"utf8")]);
  const original=snapshot();
  await page.goto(url);
  const click=id=>page.locator("#"+id).click();
  const wait=id=>page.locator("#"+id).waitFor();
  const project=path.join(root,"cards");
  fs.mkdirSync(path.join(project,"parts"),{recursive:true});
  fs.mkdirSync(path.join(project,"public"));
  const write=(file,src)=>fs.writeFileSync(path.join(project,file),src);
  const photo=await page.locator("#examples").screenshot();
  write("public/first.png",photo);
  write(".env","HIDDEN_SECRET");
  fs.mkdirSync(path.join(project,"parts/content"));
  write("parts/Card.tsx",'import Body from "./content/Body";export default function Card({title,image,url}){return <a href={url}><Body title={title} image={image}/></a>}');
  write("parts/content/Body.jsx",'import Photo from "./Photo";import Heading from "./Heading";export default ({title,image})=><div><Photo image={image} title={title}/><Heading title={title}/></div>');
  write("parts/content/Photo.tsx",'export default ({image,title})=><img src={image} alt={title}/>');
  write("parts/content/Heading.jsx",'export default ({title})=><h2>{title}</h2>');
  write("LoopA.jsx",'import B from "./LoopB";export default ()=><B/>');
  write("LoopB.jsx",'import A from "./LoopA";export default ()=><A/>');
  const data='const cards=[{title:"بهار",image:"/first.png",url:"/a"},{title:"پاییز",image:"/missing.png?token=HIDDEN_SECRET",url:"/b"}];';
  const main='export default ()=><section>{cards.map(item=><Tile key={item.title} title={item.title} image={item.image} url={item.url}/>)}</section>';
  write("shelf.tsx",'"use client";import Tile from "./parts/Card";'+data+main);
  write("inline.jsx",'const Tile=({title,image,url})=><a href={url}><h3>{title}</h3></a>;'+data+main);
  write("broken.jsx",'import Card from "./Absent";export default ()=><Card/>');
  write("cycle.jsx",'function Cycle(){return <Cycle/>} export default ()=><Cycle/>');
  write("parts/Dynamic.jsx",'export default ({title})=><h2>{fetch(title)}</h2>');
  write("unsafe.jsx",'import Card from "./parts/Dynamic";export default ()=><Card title="https://example.org"/>');
  const scan=JSON.parse(execFileSync(process.execPath,["scripts/scan.mjs","--project",project,"home","--json"],{cwd:root,encoding:"utf8"}));
  assert.equal(scan.counts.convertible,2,JSON.stringify(scan));
  assert.equal(scan.counts.manual,6);
  assert.equal(scan.counts.included,4);
  assert.match(scan.files.find(f=>f.name==="LoopA.jsx").reason,/حلقه/);
  assert.equal(scan.files.find(f=>f.name==="shelf.tsx").dependencies.length,4);
  assert.deepEqual(scan.files.find(f=>f.name==="shelf.tsx").unavailable,["public/missing.png"]);
  await page.setInputFiles("#folder",project);
  await wait("downloadReport");
  const download=page.waitForEvent("download");
  await click("downloadReport");
  const raw=fs.readFileSync(await (await download).path(),"utf8");
  assert.doesNotMatch(raw,/HIDDEN_SECRET|export default|بهار|fetch\(/);
  const report=JSON.parse(raw);
  assert.deepEqual(report.counts,scan.counts);
  assert.deepEqual(snapshot(),original);
  await page.selectOption("#projectFilter","missing");
  const row=page.locator("#projectResults article:visible");
  assert.equal(await row.count(),1);
  assert.match(await row.innerText(),/public\/missing.png/);
  await page.setViewportSize({width:390,height:840});
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
  await page.locator("#project").screenshot({path:path.join(kit,"review-cards.png")});
  await row.locator("button").click();
  await page.selectOption("#kind","home");
  await page.click("#source button:not([type=button])");
  await wait("review");
  const frame=page.frameLocator("#stage iframe");
  await frame.locator("h2").last().click();
  await page.fill("#value","زمستان");
  await click("designPhotos");
  await frame.locator("img").last().click();
  await page.setInputFiles("#photo",{name:"replacement.png",mimeType:"image/png",buffer:photo});
  await page.waitForSelector("#apply:enabled");
  await click("apply");await wait("done");
  const latest=()=>JSON.parse(fs.readFileSync(theme("pages.json"))).home.sections.at(-1);
  const values=Object.values(latest().settings);
  assert.ok(values.includes("زمستان")&&values.includes("بهار")&&values.includes("/b"));
  assert.equal(values.filter(v=>v.startsWith("/studio-")).length,2);
  assert.doesNotMatch(fs.readFileSync(theme("imported-"+latest().id+".tsx"),"utf8"),/parts\/Card|<Tile|HIDDEN_SECRET/);
  await page.reload();
  await page.setInputFiles("#folder",path.join(root,"theme"));
  await wait("downloadReport");
  await page.locator('#projectResults [data-status="connected"]').filter({hasText:latest().id}).locator("button").click();
  await wait("current");
  assert.equal(await frame.locator("h2").last().textContent(),"زمستان");
  assert.deepEqual(failures,[]);
  if(process.env.CARD_PROJECT){
    const target=process.env.CARD_PROJECT;
    fs.mkdirSync(target);
    for(const name of ["theme","scripts","public","app","lib","components","tsconfig.json","next.config.ts","package.json","package-lock.json","proxy.ts","vendor"]){
      fs.cpSync(path.join(["theme","public"].includes(name)?root:kit,name),path.join(target,name),{recursive:true});
    }
  }
  if(process.env.CARD_OUTPUT){
    const out=process.env.CARD_OUTPUT;
    fs.mkdirSync(out);
    fs.copyFileSync(theme("imported-"+latest().id+".tsx"),path.join(out,"component.tsx"));
    fs.writeFileSync(path.join(out,"section.json"),JSON.stringify({section:latest(),manifest:JSON.parse(fs.readFileSync(theme("manifest.json")))}));
  }
  if(process.env.CARD_CONTRACT){
    execFileSync(process.execPath,["--input-type=module","-e",`
      import fs from "node:fs";
      import {checkProject} from "@commerce/next-storefront/theme-tools";
      import {pageLibrary,saveContentPage} from "./scripts/saved-sections.mjs";
      saveContentPage({revision:pageLibrary().revision,key:"about",title:"درباره ما",description:"آزمایش",noindex:false,create:true});
      fs.writeFileSync(process.env.CARD_CONTRACT,JSON.stringify(checkProject(process.cwd())));
    `],{cwd:root});
  }
  console.log("PASS multi-file cards, CLI + mobile report, missing asset, edit images and title, save and reopen");
}finally{
  server?.kill();
  await browser?.close();
  fs.rmSync(root,{recursive:true,force:true});
}
