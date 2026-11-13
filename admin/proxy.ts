import { NextRequest, NextResponse } from "next/server";
export function proxy(request:NextRequest){
  const path=decodeURIComponent(request.nextUrl.pathname);
  if(path.startsWith("/admin")&&!request.cookies.has("dysonkala_access")){return NextResponse.redirect(new URL("/حساب?return=/admin",request.url))}
  const exact:Record<string,string>={"/فروشگاه":"/shop","/حساب":"/account","/سبد":"/cart","/تسویه-حساب":"/checkout","/نتیجه-پرداخت":"/payment-result","/دسته-بندی‌ها":"/categories"};
  if(exact[path]){const url=request.nextUrl.clone();url.pathname=exact[path];return NextResponse.rewrite(url)}
  for(const [fa,en] of [["/محصول/","/product/"],["/دسته/","/category/"]]){if(path.startsWith(fa)){const url=request.nextUrl.clone();url.pathname=en+path.slice(fa.length);return NextResponse.rewrite(url)}}
  return NextResponse.next();
}
export const config={matcher:["/((?!_next/static|_next/image|favicon.ico).*)"]};
