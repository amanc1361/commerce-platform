// Explicit, opt-in browser acceptance. This script never builds or deploys.
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import {createRequire} from 'node:module';
const require=createRequire(new URL('../admin/package.json',import.meta.url));
const {chromium}=require('@playwright/test');
if(process.argv.length!==3)throw Error('Usage: node scripts/accept-theme-browser.mjs CONFIG.json');
const entries=JSON.parse(fs.readFileSync(process.argv[2],'utf8'));
if(!Array.isArray(entries)||entries.length<3||new Set(entries.map(entry=>entry.name)).size!==entries.length)throw Error('Provide at least three independently designed themes with different names.');
const origins=new Set();
for(const entry of entries){
 const base=new URL(entry.baseURL);
 if(!['http:','https:'].includes(base.protocol)||base.username||base.password||base.search||base.hash||base.pathname!=='/'||origins.has(base.origin)||!Array.isArray(entry.paths)||entry.paths.length<3||entry.paths.some(route=>typeof route!=='string'||!route.startsWith('/')||route.startsWith('//')||/[?#]/.test(route)))throw Error('Each theme needs its own origin and public page paths without credentials or tokens.');
 origins.add(base.origin);
}
const output=fs.mkdtempSync(path.join(os.tmpdir(),'commerce-browser-acceptance-'));
const report={created_at:new Date().toISOString(),mode:'public-render-only',results:[],remaining:['admin-edit-save-publish','upgrade-and-guarded-rollback','real-payment','offsite-backup-and-full-restore'],status:'incomplete'};
const safeURL=value=>{try{const url=new URL(value);return url.origin+url.pathname}catch{return 'invalid-url'}};
const browser=await chromium.launch();
try{
 for(const [index,entry]of entries.entries())for(const viewport of [{width:1280,height:900},{width:390,height:844}]){
  const context=await browser.newContext({viewport});
  await context.route('**/*',route=>['GET','HEAD'].includes(route.request().method())?route.continue():route.abort('blockedbyclient'));
  for(const [pageIndex,route]of entry.paths.entries()){
   const page=await context.newPage(),errors=[],observations=[];
   page.on('pageerror',error=>errors.push({kind:'javascript',message:error.message.slice(0,1000)}));
   page.on('console',message=>{if(message.type()==='error'){const item={kind:'console',message:message.text().slice(0,1000)};if(/hydrat|Minified React error|Uncaught|TypeError|ReferenceError|SyntaxError|Failed to decode|OTS parsing error/i.test(item.message))errors.push(item);else observations.push(item)}});
   page.on('response',response=>{if(response.status()>=400&&['document','stylesheet','script','image','font'].includes(response.request().resourceType()))errors.push({kind:'resource',status:response.status(),url:safeURL(response.url())})});
   page.on('requestfailed',request=>{if(['document','stylesheet','script','image','font'].includes(request.resourceType()))errors.push({kind:'resource-network',url:safeURL(request.url())})});
   try{
    const response=await page.goto(new URL(route,entry.baseURL).href,{waitUntil:'load',timeout:45000});
    if(!response||response.status()!==200)errors.push({kind:'document',status:response?.status()});
    const state=await page.evaluate(async()=>{
     const images=[...document.images];for(const image of images)image.loading='eager';
     await Promise.race([Promise.all(images.map(image=>image.decode().catch(()=>{}))),new Promise(resolve=>setTimeout(resolve,10000))]);
     await Promise.race([document.fonts.ready,new Promise(resolve=>setTimeout(resolve,5000))]);
     return {broken:images.filter(image=>!image.complete||image.naturalWidth===0).map(image=>({src:image.currentSrc||image.src,alt:image.alt})),overflow:document.documentElement.scrollWidth>innerWidth+2};
    });
    for(const image of state.broken)errors.push({kind:'broken-image',url:safeURL(image.src),alt:image.alt});
    if(state.overflow)errors.push({kind:'horizontal-overflow'});
    await page.screenshot({path:path.join(output,`${index}-${viewport.width}-${pageIndex}.png`),fullPage:true});
   }catch(error){errors.push({kind:'navigation',message:error.message.slice(0,1000)})}
   report.results.push({theme:entry.name,origin:new URL(entry.baseURL).origin,path:route,viewport,errors,observations,render_status:errors.length?'failed':'passed'});
   await page.close();
  }
  await context.close();
 }
}finally{
 await browser.close();
 report.render_status=report.results.length&&report.results.every(result=>result.render_status==='passed')?'passed':'failed';
 fs.writeFileSync(path.join(output,'report.json'),JSON.stringify(report,null,2)+'\n');
 console.log('Evidence: '+output+'\nFull acceptance remains incomplete; see remaining in report.json.');
}
if(report.render_status!=='passed')process.exitCode=1;
