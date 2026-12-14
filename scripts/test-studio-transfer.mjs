// Run with a fresh extracted kit. Optionally set THEME_TRANSFER_FIXTURE for the Go contract test.
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import {createRequire} from "node:module";
import {spawn} from "node:child_process";
import {once} from "node:events";
import {pathToFileURL} from "node:url";
const kit=path.resolve(process.argv[2]);
const {chromium,expect}=createRequire(path.resolve("admin/package.json"))("@playwright/test");
const {transferPlan}=await import(pathToFileURL(path.join(kit,"scripts/transfer.mjs")));
const {buildPageDefinitions}=await import(pathToFileURL(path.join(kit,"node_modules/@commerce/next-storefront/theme-validation.mjs")));
const cwd=fs.mkdtempSync(path.join(kit,".transfer-test-"));
let server,browser;
try{
  for(const name of ["app","theme","scripts","public"])fs.cpSync(path.join(kit,name),path.join(cwd,name),{recursive:true});
  const read=name=>JSON.parse(fs.readFileSync(path.join(cwd,"theme",name+".json")));
  const manifest=read("manifest"),pages=read("pages");
  const old=path.join(cwd,"old");
  fs.mkdirSync(path.join(old,"theme"),{recursive:true});
  const previous={
    manifest:{id:"earlier",version:"1.0.0",contract_version:1,label:"طرح قبلی",sections:[
      {type:"cover",label:"معرفی",fields:[{key:"photo",label:"عکس",type:"image"},
      {key:"cta",label:"متن دکمه",type:"text"},{key:"copy",label:"شرح",type:"text"}]}
    ]},
    document:{theme:"earlier",version:1,theme_version:"1.0.0",seo:{title:"عنوان قدیم",description:""},
      sections:[{id:"old",type:"cover",settings:{photo:"/assets/default.png",cta:"دیدن",copy:"معرفی"}}]}
  };
  previous.manifest.sections.push({type:"questions",label:"پرسش‌ها",blocks:true,fields:[]});
  previous.document.sections.push({id:"oldFaq",type:"questions",settings:{},blocks:[
    {id:"q2",title:"ارسال",text:"پاسخ دوم"},{id:"q1",title:"مرجوعی",text:"پاسخ اول"}
  ]});
  pages.home.sections.push({id:"newFaq",type:"faq",settings:{title:"پرسش‌های متداول"},blocks:[{id:"example",title:"نمونه",text:"نمونه"}]});
  fs.writeFileSync(path.join(cwd,"theme/pages.json"),JSON.stringify(pages));
  fs.writeFileSync(path.join(old,"theme/manifest.json"),JSON.stringify(previous.manifest));
  fs.writeFileSync(path.join(old,"theme/pages.json"),JSON.stringify({home:previous.document}));
  const args={previous,manifest,document:pages.home,kind:"home"};
  const plan=transferPlan(args);
  assert.deepEqual(plan.rows.map(r=>r.suggest),["welcome/image","welcome/label","","blocks:newFaq"]);
  const choices=plan.rows.map(r=>({from:r.id,to:r.suggest||"welcome/text"}));
  for(const to of ["welcome/title","welcome/label","welcome/image","unknown/x",""]){
    assert.throws(()=>transferPlan({...args,choices:[...choices.slice(0,2),{from:"old/copy",to},choices[3]]}));
  }
  const mapping=transferPlan({...args,choices});
  assert.deepEqual(mapping.section_map,{oldFaq:"newFaq"});
  assert.equal(transferPlan({...args,mapping}).retained,4);
  const two=structuredClone(args);
  two.document.sections.push({...two.document.sections.at(-1),id:"another"});
  assert.equal(transferPlan(two).rows.at(-1).suggest,"");
  assert.equal(transferPlan({...args,mapping}).rows.length,0);
  server=spawn(process.execPath,["scripts/studio.mjs"],{cwd,stdio:["ignore","pipe","inherit"]});
  const [line]=await once(server.stdout,"data",{signal:AbortSignal.timeout(12000)});
  const url=line.toString().match(/http:\/\/127\.0\.0\.1:\d+/)[0];
  browser=await chromium.launch({executablePath:process.env.PLAYWRIGHT_CHROME_PATH});
  const page=await browser.newPage({viewport:{width:390,height:844}});
  page.setDefaultTimeout(7500);
  const review=async()=>{
    await page.goto(url);
    await page.locator("#transfer summary").click();
    await page.setInputFiles("#oldTheme",old);
    await page.waitForSelector("#saveTransfer");
  };
  await review();
  const inputs=page.locator("#transferRows select"),save=page.locator("#saveTransfer");
  await expect(inputs).toHaveCount(4);
  await expect(inputs.last()).toHaveValue("blocks:newFaq");
  await expect(save).toBeDisabled();
  await inputs.nth(2).selectOption("welcome/label");
  await expect(save).toBeDisabled();
  await inputs.nth(2).selectOption("welcome/text");
  await expect(save).toBeEnabled();
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
  assert.deepEqual(read("page-mappings"),{});
  const file=path.join(cwd,"theme/page-mappings.json");
  fs.appendFileSync(file," ");
  await save.click();
  await expect(page.locator("#error")).toContainText("تغییر");
  assert.deepEqual(read("page-mappings"),{});
  await review();
  await inputs.nth(2).selectOption("welcome/text");
  await page.locator("#transfer").screenshot({path:path.join(kit,"transfer-mobile.png")});
  await save.click();
  await expect(page.locator("#pageStatus")).toContainText("ذخیره شد");
  assert.deepEqual(read("page-mappings"),{home:mapping});
  assert.deepEqual(read("pages"),pages);
  await page.click("#undo");
  await expect(page.locator("#redo")).toBeVisible();
  assert.deepEqual(read("page-mappings"),{});
  await page.click("#redo");
  await expect(page.locator("#undo")).toBeVisible();
  assert.deepEqual(read("page-mappings"),{home:mapping});
  const home=buildPageDefinitions(manifest,pages,{},read("page-mappings")).find(p=>p.kind==="home");
  if(process.env.THEME_TRANSFER_FIXTURE)fs.writeFileSync(process.env.THEME_TRANSFER_FIXTURE,JSON.stringify({manifest,home,previous:previous.document}));
  console.log("PASS suggested, ambiguous, duplicate, live, stale, save, undo and redo with mobile Chrome");
}finally{
  await browser?.close();
  server?.kill();
  fs.rmSync(cwd,{recursive:true,force:true});
}
