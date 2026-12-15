import type {ComponentPropsWithoutRef} from "react";
import {safeURL, value, type Context, type Section} from "@commerce/storefront-contract";

type Binding = {section:Section; context:Context; field:string; fallback?:string};

function editableValue(section:Section,context:Context,field:string,fallback="") {
 return value(Object.hasOwn(section.settings,field)?section.settings[field]:fallback,context);
}
type TextTag = "h1"|"h2"|"h3"|"h4"|"h5"|"h6"|"p"|"span"|"strong"|"small"|"em"|"b"|"li";

export function EditableText({section,context,field,fallback,as:Tag="span",...props}:
 Binding & {as?:TextTag} & Omit<ComponentPropsWithoutRef<"span">,"children"|"dangerouslySetInnerHTML">) {
 return <Tag {...props} data-commerce-field={field}>{editableValue(section,context,field,fallback)}</Tag>;
}

export function EditableImage({section,context,field,fallback,altField,alt="",...props}:
 Binding & {altField?:string} & Omit<ComponentPropsWithoutRef<"img">,"src"|"srcSet"|"children">) {
 const src=safeURL(editableValue(section,context,field,fallback));
 if(!src)return null;
 return <img {...props} data-commerce-field={field} src={src} alt={altField?editableValue(section,context,altField,alt):alt}/>;
}

export function EditableLink({section,context,field,fallback,...props}:
 Binding & Omit<ComponentPropsWithoutRef<"a">,"href">) {
 const href=safeURL(editableValue(section,context,field,fallback));
 return <a {...props} data-commerce-field={field} href={href||undefined}/>;
}

export function editableBackground(section:Section,context:Context,field:string,fallback="") {
 const src=safeURL(editableValue(section,context,field,fallback));
 if(!src||/[\u0000-\u001f\u007f]/.test(src))return "none";
 // Keep the entire value inside a single quoted CSS URL.
 return 'url("'+src.replaceAll('"',"%22")+'")';
}

// A single URL per source lets the editor replace one breakpoint independently.
export function EditableSource({section,context,field,fallback,...props}:
 Binding & Omit<ComponentPropsWithoutRef<"source">,"src"|"srcSet"|"children">) {
 const src=safeURL(editableValue(section,context,field,fallback));
 if(!src||/[\s,]/.test(src))return null;
 return <source {...props} data-commerce-field={field} srcSet={src}/>;
}
