import fs from "node:fs";
import {randomUUID} from "node:crypto";

// Next and Studio may read this file concurrently. Keep the prior complete
// version visible until the replacement in the same directory is ready.
export function writeSource(file,content){
  const info=fs.lstatSync(file);
  if(!info.isFile())throw Error("فایل مقصد باید یک فایل معمولی باشد.");
  const temporary=file+"."+randomUUID()+".tmp";
  const fd=fs.openSync(temporary,"wx",info.mode);
  try{
    try{fs.writeFileSync(fd,content)}finally{fs.closeSync(fd)}
    fs.renameSync(temporary,file);
  }catch(error){
    fs.rmSync(temporary,{force:true});
    throw error;
  }
}
