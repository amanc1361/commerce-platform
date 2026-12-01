import { NextRequest,NextResponse } from "next/server";
export function proxy(request:NextRequest){
 const path=request.nextUrl.pathname;
 let response:NextResponse;
 if(path==='/api/v1'||path.startsWith('/api/v1/')||path.startsWith('/media/')){
  const api=(process.env.INTERNAL_API_URL||'http://backend:8080/api/v1').replace(/\/$/,'');
  const target=new URL(path.startsWith('/media/')?api.replace(/\/api\/v1$/,''):api);
  target.pathname=path.startsWith('/media/')?path:target.pathname+path.slice('/api/v1'.length);
  target.search=request.nextUrl.search;
  response=NextResponse.rewrite(target);
 }else response=NextResponse.next();
 if(process.env.COMMERCE_CANDIDATE==='1'||request.nextUrl.pathname.startsWith('/preview/')){
  let admin="'none'";try{admin=new URL(process.env.ADMIN_ORIGIN||"http://localhost:3020").origin}catch{}
  response.headers.set('Content-Security-Policy',`frame-ancestors 'self' ${admin}`);
  response.headers.set('Cache-Control','private, no-store');
  response.headers.set('X-Robots-Tag','noindex, nofollow');
 }
 return response;
}
export const config={matcher:['/((?!_next/static|_next/image|favicon.ico).*)']};
