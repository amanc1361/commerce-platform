export function ManagedBody({body}:{body:string}){
  return <div className="prose managed-prose">{body.split(/\n{2,}/).map((block,index)=>{
    const value=block.trim();
    if(value.startsWith("## "))return <h2 key={index}>{value.slice(3)}</h2>;
    if(value.startsWith("### "))return <h3 key={index}>{value.slice(4)}</h3>;
    return <p key={index}>{value.split("\n").map((line,lineIndex)=><span key={lineIndex}>{line}{lineIndex<value.split("\n").length-1&&<br/>}</span>)}</p>;
  })}</div>;
}
