import { NextRequest, NextResponse } from "next/server";
export async function proxy(request:NextRequest){
  let path: string;
  try {
    path = decodeURIComponent(request.nextUrl.pathname);
  } catch {
    return new NextResponse("Bad Request", { status: 400 });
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
    if(!request.cookies.has("dysonkala_access")){
      return NextResponse.redirect(new URL(`/admin-login?return=${encodeURIComponent(path)}`,request.url));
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
    if (["/assets/"].some(prefix => path.startsWith(prefix))) {
      return NextResponse.next();
    }
    return new NextResponse("Not Found", { status: 404 });
  }
}
export const config={matcher:["/((?!_next/static|_next/image|favicon.ico).*)"]};
