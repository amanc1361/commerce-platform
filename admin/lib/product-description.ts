export type DescriptionSection={
  number:number;
  label:string;
  title:string;
  paragraphs:string[];
};

export type StructuredDescription={
  introduction:string[];
  sections:DescriptionSection[];
  paragraphs:string[];
};

const persianDigits="۰۱۲۳۴۵۶۷۸۹";

function numericValue(value:string){
  const latin=[...value].map(character=>{
    const index=persianDigits.indexOf(character);
    return index>=0?String(index):character;
  }).join("");
  return Number(latin);
}

function clean(value:string){
  return value.replace(/\s+/g," ").trim();
}

export function splitDescriptionParagraphs(value:string){
  const text=clean(value);
  if(!text)return [];
  const sentences=text.split(/(?<=[.!؟!])\s+/u).filter(Boolean);
  if(sentences.length<2)return [text];
  const paragraphs:string[]=[];
  let current="";
  let count=0;
  for(const sentence of sentences){
    const candidate=current?`${current} ${sentence}`:sentence;
    if(current&&(candidate.length>520||count>=3)){
      paragraphs.push(current);
      current=sentence;
      count=1;
    }else{
      current=candidate;
      count++;
    }
  }
  if(current)paragraphs.push(current);
  return paragraphs;
}

const knownHeadings=[
  /^(طراحی و کیفیت ساخت)/u,
  /^(مشخصات فنی)/u,
  /^(قدرت مکش و عملکرد نظافت)/u,
  /^(عملکرد نظافت)/u,
  /^(باتری و (?:مدت[‌ ]?زمان|زمان) (?:استفاده|کارکرد))/u,
  /^(سیستم فیلتراسیون(?: و مناسب بودن برای افراد حساس)?)/u,
  /^(ظرفیت مخزن و شعاع عملکرد)/u,
  /^(میزان صدا و راحتی استفاده)/u,
  /^(امکانات کاربردی و لوازم جانبی)/u,
  /^(مزایا(?: و معایب)?)/u,
  /^(نکات مهم(?: پیش از خرید| نگهداری(?: از [^؟.!]{1,50})?)?)/u,
  /^(جمع‌بندی نهایی|جمع‌بندی)/u,
];

function sectionCopy(value:string,label:string){
  const text=clean(value);
  const questionEnd=text.indexOf("؟");
  if(questionEnd>0&&questionEnd<130){
    return {title:text.slice(0,questionEnd+1),body:text.slice(questionEnd+1).trim()};
  }
  const colonEnd=text.indexOf(":");
  if(colonEnd>0&&colonEnd<75){
    return {title:text.slice(0,colonEnd),body:text.slice(colonEnd+1).trim()};
  }
  for(const pattern of knownHeadings){
    const match=text.match(pattern);
    if(match)return {title:match[1],body:text.slice(match[1].length).trim()};
  }
  const bodyMarkers=[" یکی از"," این "," در این "," دایسون "," نام "," وجود "," طبق "," برای "," اگر "];
  const boundary=bodyMarkers.map(item=>text.indexOf(item)).filter(index=>index>=5&&index<=100).sort((a,b)=>a-b)[0];
  if(boundary)return {title:text.slice(0,boundary).trim(),body:text.slice(boundary).trim()};
  return {title:`بخش ${label}`,body:text};
}

export function structureProductDescription(value:string):StructuredDescription{
  const text=clean(value);
  const marker=/(^|\s)([۰-۹0-9]{1,2})\.\s+/gu;
  const matches=[...text.matchAll(marker)];
  if(matches.length<2){
    return {introduction:[],sections:[],paragraphs:splitDescriptionParagraphs(text)};
  }

  const introductionEnd=(matches[0].index||0)+matches[0][1].length;
  const introduction=splitDescriptionParagraphs(text.slice(0,introductionEnd));
  const sections=matches.map((match,index)=>{
    const start=(match.index||0)+match[0].length;
    const end=index+1<matches.length?(matches[index+1].index||text.length)+matches[index+1][1].length:text.length;
    const label=match[2];
    const copy=sectionCopy(text.slice(start,end),label);
    return {
      number:numericValue(label),
      label,
      title:copy.title,
      paragraphs:splitDescriptionParagraphs(copy.body),
    };
  });

  const uniqueNumbers=new Set(sections.map(section=>section.number));
  if(uniqueNumbers.size===sections.length)sections.sort((a,b)=>a.number-b.number);
  return {introduction,sections,paragraphs:[]};
}
