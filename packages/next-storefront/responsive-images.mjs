// Syntax shared by source attachment, runtime rendering and preview selection.
// This accepts the kit's deliberately restricted srcSet subset, not data URLs
// or URLs containing commas/whitespace. URL permissions are checked separately.
export function validateImageDescriptors(descriptors){
 if(!Array.isArray(descriptors)||descriptors.length>10)throw Error('حداکثر ۱۰ تصویر واکنش‌گرا قابل تعریف است.');
 const seen=new Set();let family='';
 for(const descriptor of descriptors){
  if(typeof descriptor!=='string'||!/^(?:[1-9][0-9]*w|(?:[1-9][0-9]*|0\.[0-9]+|[1-9][0-9]*\.[0-9]+)x)?$/.test(descriptor))throw Error('اندازه تصویر واکنش‌گرا معتبر نیست.');
  const next=descriptor.endsWith('w')?'w':'x',amount=descriptor?Number(descriptor.slice(0,-1)):1;
  if(!Number.isFinite(amount)||amount<=0||next==='w'&&!Number.isSafeInteger(amount)||family&&family!==next||seen.has(next+':'+amount))throw Error('اندازه تصاویر باید یکتا و همگی از نوع w یا x باشد.');
  seen.add(next+':'+amount);family=next;
 }
}
export function parseImageCandidates(raw){
 if(typeof raw!=='string'||raw.length>12000)throw Error('مقدار تصاویر واکنش‌گرا معتبر نیست.');
 if(!raw.trim())return [];
 const rows=raw.split(',').map(part=>{
  const match=part.trim().match(/^(\S+)(?:\s+(\S+))?$/);
  if(!match)throw Error('ساختار تصویر واکنش‌گرا پشتیبانی نمی‌شود.');
  return {url:match[1],descriptor:match[2]??''};
 });
 validateImageDescriptors(rows.map(row=>row.descriptor));return rows;
}
