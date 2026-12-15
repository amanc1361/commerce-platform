import { safeURL, value, type Theme, type SectionComponent } from "@commerce/storefront-contract";

const rial=(n:number)=>`${n.toLocaleString("fa-IR")} ریال`;
const Hero:SectionComponent=({section:s,context:c})=>{
 const image=safeURL(value(s.settings.image,c)),href=safeURL(s.settings.href||"");
 return <div className={`sf-hero ${image?"sf-has-image":""}`}><div><p className="sf-eyebrow">{c.store.name}</p>{s.settings.title&&<h1 data-commerce-field="title">{value(s.settings.title,c)}</h1>}{s.settings.text&&<p data-commerce-field="text" className="sf-lead">{value(s.settings.text,c)}</p>}{href&&s.settings.label&&<a data-commerce-field="href" className="sf-button" href={href}><span data-commerce-field="label">{value(s.settings.label,c)}</span></a>}</div>{image&&<img data-commerce-field="image" src={image} alt="" width={1200} height={900} fetchPriority="high"/>}</div>;
};
const Text:SectionComponent=({section:s,context:c})=>{
 const image=safeURL(value(s.settings.image,c));
 return <div className={`sf-editorial ${image?"sf-has-image":""}`}><div>{s.settings.title&&<h2 data-commerce-field="title">{value(s.settings.title,c)}</h2>}<div data-commerce-field="text" className="sf-prose">{s.settings.text==="{{product.description}}"&&c.productDescription?c.productDescription:value(s.settings.text,c).split(/\n{2,}/).map((p,i)=><p key={i}>{p}</p>)}</div></div>{image&&<img data-commerce-field="image" src={image} alt="" width={1000} height={800} loading="lazy"/>}</div>;
};
const Grid:SectionComponent=({section:s,context:c})=><div><div className="sf-section-title"><h2 data-commerce-field="title">{value(s.settings.title,c)||"محصولات"}</h2><a href="/shop">مشاهده همه</a></div><div className="sf-product-grid">{c.products?.map(p=><article key={p.id} className="sf-product-card"><a href={`/product/${encodeURIComponent(p.slug)}`}>{safeURL(p.image||"")?<img src={safeURL(p.image!)} alt={p.name} width={600} height={600} loading="lazy"/>:<div className="sf-image-placeholder"/>}<h3>{p.name}</h3></a><p>{p.price?rial(p.price.amount):"استعلام قیمت"}</p></article>)}</div>{!c.products?.length&&<p className="sf-muted">هنوز محصولی برای نمایش وجود ندارد.</p>}</div>;
const ProductMain:SectionComponent=({context:c})=>c.product?<article className="sf-product-main">{safeURL(c.product.image||"")?<img data-commerce-field="image" src={safeURL(c.product.image!)} alt={c.product.name} width={1000} height={1000} fetchPriority="high"/>:<div data-commerce-field="image" className="sf-image-placeholder"/>}<div><p className="sf-eyebrow">{c.product.brand||c.store.name}</p><h1 data-commerce-field="name">{c.product.name}</h1><p className="sf-lead">{c.product.shortDescription}</p><p className="sf-price">{c.product.price?rial(c.product.price.amount):"استعلام قیمت"}</p>{c.purchase}</div></article>:null;
const Specs:SectionComponent=({section:s,context:c})=>c.product?.specifications?.length?<div><h2 data-commerce-field="title">{value(s.settings.title,c)||"مشخصات"}</h2><dl className="sf-specs">{c.product.specifications.map((v,i)=><div key={i}><dt>{v.name}</dt><dd>{v.value}</dd></div>)}</dl></div>:null;
const FAQ:SectionComponent=({section:s,context:c})=><div className="sf-faq"><h2 data-commerce-field="title">{value(s.settings.title,c)||"پرسش‌های متداول"}</h2>{s.blocks?.map(b=><details key={b.id} data-commerce-block={b.id}><summary data-commerce-block-field="title">{b.title}</summary><p data-commerce-block-field="text">{b.text}</p></details>)}</div>;
const Features:SectionComponent=({section:s,context:c})=><div><h2 data-commerce-field="title">{value(s.settings.title,c)}</h2><div className="sf-features">{s.blocks?.map(b=><article key={b.id} data-commerce-block={b.id}><h3 data-commerce-block-field="title">{b.title}</h3><p data-commerce-block-field="text">{b.text}</p></article>)}</div></div>;
function links(items?:{label:string;href:string}[]|null) {
 return (items??[]).filter(item=>item.label?.trim() && safeURL(item.href));
}
const Header:Theme["Header"]=({store})=>{
 const menu=links(store.menu_links);
 const logo=safeURL(store.logo_url??"");
 const announcement=safeURL(store.announcement_link_href??"");
 return <>
   {store.announcement_text && <div className="sf-announcement" data-commerce-store="announcement">{store.announcement_text}
     {announcement && store.announcement_link_label && <a href={announcement}>{store.announcement_link_label}</a>}
   </div>}
   <header className="sf-header" data-commerce-store="menu">
     <a className="sf-brand" data-commerce-store="brand" href="/">{logo && <img src={logo} alt=""/>}{store.name||"فروشگاه"}</a>
     <nav aria-label="منوی فروشگاه">
       {menu.map((item,index)=><a key={index} href={item.href}>{item.label}</a>)}
       {([["/shop","محصولات"],["/cart","سبد خرید"],["/account","حساب کاربری"]]).map(([href,label])=>
         menu.some(item=>item.href===href)?null:<a key={href} href={href}>{label}</a>)}
     </nav>
   </header>
 </>;
};
const Footer:Theme["Footer"]=({store})=>{
 const logo=safeURL(store.logo_url??"");
 const phones=[...new Set([store.footer_mobile,store.footer_landline].filter(Boolean))];
 if(!phones.length && store.phone)phones.push(store.phone);
 const social=safeURL(store.social_url??"");
 const seal=store.enamad_id && store.enamad_code && new URLSearchParams({id:store.enamad_id,Code:store.enamad_code});
 return <footer className="sf-footer" data-commerce-store="footer">
   <strong className="sf-brand" data-commerce-store="brand">{logo && <img src={logo} alt=""/>}{store.name||"فروشگاه"}</strong>
   <p data-commerce-store="contact">{store.footer_address||store.address}</p>
   <nav aria-label="پیوندهای پایین سایت">
     {phones.map(phone=><a key={phone} data-commerce-store="contact" href={`tel:${phone}`}>{phone}</a>)}
     {links(store.footer_links).map((item,index)=><a key={index} href={item.href}>{item.label}</a>)}
     {social && <a data-commerce-store="contact" href={social}>شبکه اجتماعی</a>}
     {seal && <a data-commerce-store="seal" href={`https://trustseal.enamad.ir/?${seal}`}>استعلام اینماد</a>}
   </nav>
 </footer>;
};
export const reference:Theme={id:"reference",contractVersion:1,label:"قالب مرجع",Header,Footer,sections:{hero:Hero,text:Text,"product-grid":Grid,"product-main":ProductMain,specifications:Specs,faq:FAQ,features:Features}};
