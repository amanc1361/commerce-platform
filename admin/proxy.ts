import {adminReturnPath} from "./lib/admin-navigation";
import { NextRequest, NextResponse } from "next/server";
async function routeRequest(request:NextRequest){
  let path: string;
  try {
    path = decodeURIComponent(request.nextUrl.pathname);
  } catch {
    return new NextResponse("Bad Request", { status: 400 });
  }
  // In a split-origin preview the editor cannot read the storefront's
  // public file through its own static assets. Forward no session headers.
  if(path==="/commerce-editor.json"&&process.env.INTERNAL_STOREFRONT_URL){
    const headers={"Cache-Control":"no-store"};
    try{
      const url=new URL("/commerce-editor.json",process.env.INTERNAL_STOREFRONT_URL);
      const response=await fetch(url,{cache:"no-store",credentials:"omit",redirect:"error",signal:AbortSignal.timeout(2200)});
      if(response.ok){
        const data=await response.json();
        if(data?.version===1&&data.features&&typeof data.features==="object"){
          const features=Object.fromEntries(["showcase","rows","gallery","menu","announcement"]
            .filter(key=>typeof data.features[key]==="boolean").map(key=>[key,data.features[key]]));
          return NextResponse.json({version:1,features},{headers});
        }
      }
    }catch{ /* Missing declarations leave the original editor available. */ }
    return new NextResponse(null,{status:404,headers});
  }
  const isAPI = path === "/api/v1" || path.startsWith("/api/v1/");
  const isMedia = path.startsWith("/media/");
  if (isAPI || isMedia) {
    const apiBase = (process.env.INTERNAL_API_URL || "http://backend:8080/api/v1").replace(/\/$/, "");
    const destination = new URL(isMedia ? apiBase.replace(/\/api\/v1$/, "") : apiBase);
    destination.pathname = isMedia ? request.nextUrl.pathname : destination.pathname + request.nextUrl.pathname.slice("/api/v1".length);
    destination.search = request.nextUrl.search;
    return NextResponse.rewrite(destination);
  }
  if(path==="/admin-login")return NextResponse.next();
  if(path==="/admin"||path.startsWith("/admin/")){
    if(!request.cookies.has("commerce_access")){
      return NextResponse.redirect(new URL(`/admin-login?return=${encodeURIComponent(adminReturnPath(path+request.nextUrl.search))}`,request.url));
    }
    return NextResponse.next();
  }
  {
    if (path === "/") return NextResponse.redirect(new URL("/admin", request.url));
    if (path === "/robots.txt") {
      return new NextResponse("User-agent: *\nDisallow: /\n", {
        headers: { "Content-Type": "text/plain; charset=utf-8" },
      });
    }
    if (["/assets/", "/fonts/", "/admin-assets/"].some(prefix => path.startsWith(prefix))) {
      return NextResponse.next();
    }
    return new NextResponse("Not Found", { status: 404 });
  }
}
export const config={matcher:["/((?!_next/static|_next/image|favicon.ico).*)"]};

export async function proxy(request:NextRequest){
 const response=await routeRequest(request);
 let storefront="";try{storefront=new URL(process.env.ADMIN_STOREFRONT_URL||"").origin}catch{}
 const dev=process.env.NODE_ENV==="development";
 response.headers.set("Content-Security-Policy",[`default-src 'self'`,`script-src 'self' 'unsafe-inline'${dev?" 'unsafe-eval'":""}`,`style-src 'self' 'unsafe-inline'`,`img-src 'self' data: blob: http: https:`,`font-src 'self' data:`,`connect-src 'self' http: https:`,`media-src 'self' blob: http: https:`,`frame-src 'self' ${storefront}`,`object-src 'none'`,`base-uri 'self'`,`form-action 'self'`,`frame-ancestors 'none'`].join('; '));
 return response;
}
