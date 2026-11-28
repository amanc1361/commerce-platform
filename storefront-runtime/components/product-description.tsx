import {decodeDescriptionBlocks,structureProductDescription} from "@/lib/product-description";

export function ProductDescription({description}:{description:string}){
  const blocks=decodeDescriptionBlocks(description);
  if(blocks)return <div className="product-description-content description-blocks">{blocks.map(block=>{
    if(block.type==="heading")return <h3 key={block.id}>{renderSpans(block.spans,block.text)}</h3>;
    if(block.type==="bullets")return block.ordered?<ol key={block.id}>{block.items.filter(Boolean).map((item,index)=><li key={`${block.id}-${index}`}>{item}</li>)}</ol>:<ul key={block.id}>{block.items.filter(Boolean).map((item,index)=><li key={`${block.id}-${index}`}>{item}</li>)}</ul>;
    return <p key={block.id}>{renderSpans(block.spans,block.text)}</p>;
  })}</div>;
  const content=structureProductDescription(description);
  return <div className="product-description-content">
    {content.introduction.length>0&&<div className="description-introduction">{content.introduction.map((paragraph,index)=><p key={`intro-${index}`}>{paragraph}</p>)}</div>}
    {content.sections.length>0?<div className="description-sections">{content.sections.map((section,index)=><details className="description-section" open={index===0} key={`${section.number}-${index}`}>
      <summary><span aria-hidden="true">{section.label}</span><h3>{section.title}</h3></summary>
      <div>{section.paragraphs.map((paragraph,paragraphIndex)=><p key={`${section.number}-${paragraphIndex}`}>{paragraph}</p>)}</div>
    </details>)}</div>:<div className="description-paragraphs">{content.paragraphs.map((paragraph,index)=><p key={`paragraph-${index}`}>{paragraph}</p>)}</div>}
  </div>;
}

function renderSpans(spans:import("@/lib/product-description").DescriptionSpan[]|undefined,fallback:string){return spans?.length?spans.map((span,index)=>span.bold?<strong key={index}>{span.italic?<em>{span.text}</em>:span.text}</strong>:span.italic?<em key={index}>{span.text}</em>:<span key={index}>{span.text}</span>):fallback}
