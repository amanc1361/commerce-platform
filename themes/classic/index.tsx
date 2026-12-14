import { reference } from "@commerce/theme-reference";
import { value, type Theme } from "@commerce/storefront-contract";

// A second package demonstrates replacing a section without changing the API/admin.
export const classic:Theme={...reference,id:"classic",label:"قالب کلاسیک",Header:({store})=><div className="sf-classic-header">{reference.Header({store})}</div>,Footer:({store})=><div className="sf-classic-footer">{reference.Footer({store})}</div>,sections:{...reference.sections,hero:({section,context})=><div className="sf-classic-hero"><span className="sf-eyebrow">{context.store.name}</span><h1 data-commerce-field="title">{value(section.settings.title,context)}</h1><p data-commerce-field="text" className="sf-lead">{value(section.settings.text,context)}</p>{reference.sections.hero({section:{...section,settings:{...section.settings,title:"",text:""}},context})}</div>}};
