import {checkStandalone} from "./designer-kit/archive.mjs";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import assert from "node:assert/strict";
const root=fs.mkdtempSync(path.join(os.tmpdir(),"standalone-review-"));
try{
 const base=path.join(root,".next/standalone");
 fs.mkdirSync(path.join(base,"node_modules/next"),{recursive:true});
 fs.writeFileSync(path.join(base,"server.js"),"");
 fs.writeFileSync(path.join(base,"node_modules/next/package.json"),"{}");
 checkStandalone(root);
 fs.symlinkSync("next",path.join(base,"node_modules/internal"));
 checkStandalone(root);
 fs.writeFileSync(path.join(root,"external.txt"),"");
 fs.symlinkSync(path.join(root,"external.txt"),path.join(base,"external"));
 assert.throws(()=>checkStandalone(root),/بیرونی/);
 fs.unlinkSync(path.join(base,"external"));
 fs.symlinkSync("missing",path.join(base,"broken"));
 assert.throws(()=>checkStandalone(root),/پیدا نشد/);
 console.log("PASS portable standalone, internal links, escaping links and broken dependencies");
}finally{fs.rmSync(root,{recursive:true,force:true})}
