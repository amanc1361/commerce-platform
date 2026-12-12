import {chromium} from '../admin/node_modules/playwright-core/index.mjs';
import {pathToFileURL,fileURLToPath} from 'node:url';
import path from 'node:path';
import fs from 'node:fs';
const out=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'../delivery/deployment-guides');
const browser=await chromium.launch({executablePath:'/usr/bin/google-chrome',args:['--no-sandbox'],headless:true});
try {
 const page=await browser.newPage();
 await page.goto(pathToFileURL(out+'/deployment-guides.fa.html').href);
 await page.evaluate(()=>document.fonts.ready);
 await page.emulateMedia({media:'print'});
 const checks=await page.evaluate(()=>({chapters:document.querySelectorAll('.chapter').length,fonts:document.fonts.check('16px Fa'),tables:document.querySelectorAll('table').length,codeBlocks:document.querySelectorAll('pre').length}));
 await page.pdf({path:out+'/deployment-guides.fa.pdf',format:'A4',printBackground:true,preferCSSPageSize:true,tagged:true,outline:true,displayHeaderFooter:true,headerTemplate:'<span></span>',footerTemplate:'<div style="font:9px sans-serif;width:100%;text-align:center;color:#637580"><span class="pageNumber"></span> / <span class="totalPages"></span> · Commerce Platform</div>'});
 fs.writeFileSync(out+'/render-check.json',JSON.stringify(checks,null,2));
 console.log(checks);
}finally{await browser.close()}
