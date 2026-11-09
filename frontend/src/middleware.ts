import { NextRequest, NextResponse } from "next/server";

export function middleware(request: NextRequest) {
  if (request.nextUrl.pathname.startsWith("/c/")) {
    // RSC/prefetch and tracking parameters must not turn the base page dynamic.
    const hasFilters = ["q", "page", "pet_type", "sort", "min_price", "max_price"]
      .some(key => request.nextUrl.searchParams.has(key));
    if (hasFilters) {
      const url = request.nextUrl.clone();
      url.pathname = url.pathname.replace(/^\/c\//, "/catalog-filter/");
      return NextResponse.rewrite(url);
    }
    return NextResponse.next();
  }
  // The server admin layout validates the API session and redirects on the
  // current origin. A cookie-only redirect here cannot validate that session.
  const response = NextResponse.next();
  response.headers.set("Cache-Control", "no-store, no-cache, must-revalidate");
  response.headers.set("X-Robots-Tag", "noindex, nofollow");
  return response;
}

export const config = {
  matcher: ["/admin/:path*", "/account/:path*", "/cart", "/checkout", "/login", "/register", "/track-order", "/forgot-password", "/reset-password", "/c/:path*"],
};
