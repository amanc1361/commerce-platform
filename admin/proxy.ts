import { NextRequest, NextResponse } from "next/server";
export async function proxy(request:NextRequest){
  const path=decodeURIComponent(request.nextUrl.pathname);
  if((path==="/admin"||path.startsWith("/admin/"))&&!request.cookies.has("dysonkala_access")){return NextResponse.redirect(new URL(`/حساب?return=${encodeURIComponent(path)}`,request.url))}
  const exact:Record<string,string>={"/فروشگاه":"/shop","/حساب":"/account","/سبد":"/cart","/تسویه-حساب":"/checkout","/نتیجه-پرداخت":"/payment-result","/دسته-بندی‌ها":"/categories","/علاقه-مندی":"/wishlist"};
  if(exact[path]){const url=request.nextUrl.clone();url.pathname=exact[path];return NextResponse.rewrite(url)}
  for(const [fa,en] of [["/محصول/","/product/"],["/دسته/","/category/"]]){if(path.startsWith(fa)){const url=request.nextUrl.clone();url.pathname=en+path.slice(fa.length);return NextResponse.rewrite(url)}}
  try{
    const base=(process.env.INTERNAL_API_URL||process.env.NEXT_PUBLIC_API_URL||"http://localhost:8080/api/v1").replace(/\/$/,"");
    const response=await fetch(`${base}/redirects/resolve?path=${encodeURIComponent(path)}`,{cache:"no-store"});
    if(response.ok){const rule=(await response.json()).data as {target_path:string;status_code:number};return NextResponse.redirect(new URL(rule.target_path,request.url),rule.status_code)}
  }catch{}
  return NextResponse.next();
}
export const config={matcher:["/((?!_next/static|_next/image|favicon.ico).*)"]};
