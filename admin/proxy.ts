import { NextRequest, NextResponse } from "next/server";
export async function proxy(request:NextRequest){
  let path: string;
  try {
    path = decodeURIComponent(request.nextUrl.pathname);
  } catch {
    return new NextResponse("Bad Request", { status: 400 });
  }
  const adminOnly = process.env.FRONTEND_MODE === "admin";

  if (!adminOnly) {
    const clickID = request.nextUrl.searchParams.get("torob_clid")?.trim();
    if (clickID && clickID.length <= 200 && !/[\u0000-\u0020\u007f]/.test(clickID)) {
      const response = NextResponse.next();
      const cookieOptions = { httpOnly: true, sameSite: "lax" as const, secure: request.nextUrl.protocol === "https:", path: "/", maxAge: 60 * 60 * 24 * 7 };
      response.cookies.set("torob_clid", clickID, cookieOptions);
      response.cookies.set("torob_clid_at", String(Math.floor(Date.now() / 1000)), cookieOptions);
      return response;
    }
  }
  const isAPI = path === "/api/v1" || path.startsWith("/api/v1/");
  const isMedia = path.startsWith("/media/");
  if (adminOnly && (isAPI || isMedia)) {
    const apiBase = (process.env.INTERNAL_API_URL || "http://backend:8080/api/v1").replace(/\/$/, "");
    const destination = new URL(isMedia ? apiBase.replace(/\/api\/v1$/, "") : apiBase);
    destination.pathname += isMedia ? request.nextUrl.pathname : request.nextUrl.pathname.slice("/api/v1".length);
    destination.search = request.nextUrl.search;
    return NextResponse.rewrite(destination);
  }
  if(path==="/admin-login"||isAPI)return NextResponse.next();
  if(path==="/admin"||path.startsWith("/admin/")){
    if(!request.cookies.has("dysonkala_access")){
      return NextResponse.redirect(new URL(`/admin-login?return=${encodeURIComponent(path)}`,request.url));
    }
    return NextResponse.next();
  }
  if (adminOnly) {
    if (path === "/") return NextResponse.redirect(new URL("/admin", request.url));
    if (path === "/robots.txt") {
      return new NextResponse("User-agent: *\nDisallow: /\n", {
        headers: { "Content-Type": "text/plain; charset=utf-8" },
      });
    }
    if (["/assets/", "/campaign/", "/category-cutouts/"].some(prefix => path.startsWith(prefix))) {
      return NextResponse.next();
    }
    return new NextResponse("Not Found", { status: 404 });
  }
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
