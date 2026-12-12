import {chromium} from '../../admin/node_modules/playwright-core/index.mjs';
import fs from 'node:fs';
import path from 'node:path';
import {pathToFileURL,fileURLToPath} from 'node:url';
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'../..');
const output=path.join(root,'delivery/frontend-handoff');
const browser=await chromium.launch({executablePath:'/opt/google/chrome/chrome',headless:true,args:['--no-sandbox']});
try{
 const page=await browser.newPage({viewport:{width:673,height:1002},deviceScaleFactor:1});
 await page.emulateMedia({media:'print'});
 const file=path.join(output,'frontend-developer-guide.fa.html');
 await page.goto(pathToFileURL(file).href);
 await page.evaluate(()=>document.fonts.ready);
 const stats=await page.evaluate(()=>{
  const max=265*96/25.4;
  for(const section of document.querySelectorAll('.page'))if(section.getBoundingClientRect().height>max+2)section.classList.add('compact');
  return [...document.querySelectorAll('.page')].map((section,i)=>{
   const body=section.querySelector('.body').getBoundingClientRect(),footer=section.querySelector('.footer').getBoundingClientRect();
   return {page:i+1,height:Math.round(section.getBoundingClientRect().height),bodyBottom:Math.round(body.bottom),footerTop:Math.round(footer.top),overlap:body.bottom>footer.top-5,overflow:section.getBoundingClientRect().height>max+2,compact:section.classList.contains('compact')};
  });
 });
 fs.writeFileSync(path.join(output,'layout-check.json'),JSON.stringify(stats,null,2));
 const invalid=stats.filter(s=>s.overlap||s.overflow);
 if(invalid.length)throw Error('PDF page layout needs adjustment: '+JSON.stringify(invalid));
 await page.pdf({path:path.join(output,'frontend-developer-guide.fa.pdf'),format:'A4',preferCSSPageSize:true,printBackground:true,displayHeaderFooter:false,tagged:true,outline:true});
 fs.writeFileSync(file,await page.content());
 console.log('Rendered PDF; all '+stats.length+' chapters fit their pages.');
}finally{await browser.close()}
