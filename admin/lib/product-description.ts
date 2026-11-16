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

export type DescriptionBlock =
  | { id: string; type: "heading"; text: string; spans?: DescriptionSpan[] }
  | { id: string; type: "paragraph"; text: string; spans?: DescriptionSpan[] }
  | { id: string; type: "bullets"; items: string[]; ordered?: boolean };

export type DescriptionSpan = { text: string; bold?: boolean; italic?: boolean };

const blocksPrefix = "dysonkala:blocks:v1\n";

export function createDescriptionBlock(type: DescriptionBlock["type"] = "paragraph"): DescriptionBlock {
  const id = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
  return type === "bullets" ? { id, type, items: [""] } : { id, type, text: "" };
}

export function encodeDescriptionBlocks(blocks: DescriptionBlock[]) {
  return `${blocksPrefix}${JSON.stringify(blocks)}`;
}

export function decodeDescriptionBlocks(value: string): DescriptionBlock[] | null {
  if (!value.startsWith(blocksPrefix)) return null;
  try {
    const parsed: unknown = JSON.parse(value.slice(blocksPrefix.length));
    if (!Array.isArray(parsed)) return null;
    const blocks = parsed.flatMap((entry): DescriptionBlock[] => {
      if (!entry || typeof entry !== "object") return [];
      const item = entry as Record<string, unknown>;
      const id = typeof item.id === "string" ? item.id : createDescriptionBlock().id;
      if ((item.type === "heading" || item.type === "paragraph") && typeof item.text === "string") {
        const spans = Array.isArray(item.spans) ? item.spans.flatMap((span): DescriptionSpan[] => span && typeof span === "object" && typeof (span as DescriptionSpan).text === "string" ? [{ text: (span as DescriptionSpan).text, bold: (span as DescriptionSpan).bold === true || undefined, italic: (span as DescriptionSpan).italic === true || undefined }] : []) : undefined;
        return [{ id, type: item.type, text: item.text, spans }];
      }
      if (item.type === "bullets" && Array.isArray(item.items)) return [{ id, type: "bullets", items: item.items.filter((part): part is string => typeof part === "string"), ordered: item.ordered === true || undefined }];
      return [];
    });
    return blocks.length ? blocks : [createDescriptionBlock()];
  } catch { return null; }
}

export function descriptionBlocksFromLegacy(value: string): DescriptionBlock[] {
  const structured = structureProductDescription(value);
  const blocks: DescriptionBlock[] = [];
  const paragraph = (text: string): DescriptionBlock => ({ id: createDescriptionBlock().id, type: "paragraph", text });
  const heading = (text: string): DescriptionBlock => ({ id: createDescriptionBlock().id, type: "heading", text });
  structured.introduction.forEach(text => blocks.push(paragraph(text)));
  structured.sections.forEach(section => {
    blocks.push(heading(section.title));
    section.paragraphs.forEach(text => blocks.push(paragraph(text)));
  });
  structured.paragraphs.forEach(text => blocks.push(paragraph(text)));
  return blocks.length ? blocks : [createDescriptionBlock()];
}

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
