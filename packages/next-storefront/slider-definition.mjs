import definition from "./landing-slider.json" with {type:"json"};
function freeze(value){
 if(value&&typeof value==='object'){for(const child of Object.values(value))freeze(child);Object.freeze(value);}
 return value;
}
export const landingSliderDefinition=freeze(definition);
export const landingSliderField=definition.fields.find(field=>field.key==='slides');
// Labels and field order are presentation; types, limits, sources and required
// flags must still agree with the reader shipped in this SDK.
function shape(value){
 if(Array.isArray(value)){
  const items=value.map(shape);
  return value.every(item=>item&&typeof item==='object'&&typeof item.key==='string')?items.sort((a,b)=>a.key.localeCompare(b.key)):items;
 }
 if(value&&typeof value==='object')return Object.fromEntries(Object.keys(value).filter(key=>key!=='label').sort().map(key=>[key,shape(value[key])]));
 return value;
}
export function isLandingSliderDefinition(value){return JSON.stringify(shape(value))===JSON.stringify(shape(landingSliderDefinition))}
