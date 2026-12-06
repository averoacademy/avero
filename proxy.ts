import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import { jwtVerify } from "jose";
import { ADMIN_COOKIE_NAME } from "@/lib/adminAuth";
import { USER_COOKIE_NAME } from "@/lib/userAuth";

async function verifyJwtWithRole(token: string | undefined, requiredRole?: string): Promise<boolean> {
  if (!token) return false;
  const secret = process.env.JWT_SECRET;
  if (!secret) return false;

  try {
    const { payload } = await jwtVerify(token, new TextEncoder().encode(secret));
    if (requiredRole && payload.role !== requiredRole) {
      return false;
    }
    return Boolean(payload.userId);
  } catch {
    return false;
  }
}

export async function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl;
  const adminToken = request.cookies.get(ADMIN_COOKIE_NAME)?.value;
  const cookieUserToken = request.cookies.get(USER_COOKIE_NAME)?.value;
  const authHeader = request.headers.get("authorization");
  const bearerToken = authHeader?.startsWith("Bearer ") ? authHeader.substring(7) : null;
  const userToken = cookieUserToken || bearerToken || undefined;

  const isAdminRoute = pathname.startsWith("/admin");
  const isAdminLoginRoute = pathname === "/admin/login";
  const isAdminApiRoute = pathname.startsWith("/api/admin") && !pathname.startsWith("/api/admin/auth/login");

  const isUserDashboardRoute = pathname.startsWith("/dashboard");
  const isUserApiRoute = pathname.startsWith("/api/user");

  // Protect /admin routes (except /admin/login)
  if (isAdminRoute && !isAdminLoginRoute) {
    const isValidAdmin = await verifyJwtWithRole(adminToken, "admin");
    if (!isValidAdmin) {
      const loginUrl = new URL("/admin/login", request.url);
      loginUrl.searchParams.set("from", pathname);
      return NextResponse.redirect(loginUrl);
    }
  }

  // Redirect logged-in admin away from /admin/login to /admin
  if (isAdminLoginRoute && (await verifyJwtWithRole(adminToken, "admin"))) {
    return NextResponse.redirect(new URL("/admin", request.url));
  }

  // Guard /api/admin/* routes
  if (isAdminApiRoute) {
    const isValidAdmin = await verifyJwtWithRole(adminToken, "admin");
    if (!isValidAdmin) {
      return NextResponse.json(
        { error: "Unauthorized access to admin API." },
        { status: 401 }
      );
    }
  }

  // Protect /dashboard routes
  if (isUserDashboardRoute) {
    const isValidUser = await verifyJwtWithRole(userToken);
    if (!isValidUser) {
      const loginUrl = new URL("/login", request.url);
      loginUrl.searchParams.set("from", pathname);
      return NextResponse.redirect(loginUrl);
    }
  }

  // Guard /api/user/* routes
  if (isUserApiRoute) {
    const isValidUser = await verifyJwtWithRole(userToken);
    if (!isValidUser) {
      return NextResponse.json(
        { error: "Unauthorized access to student API." },
        { status: 401 }
      );
    }
  }

  return NextResponse.next();
}

export const config = {
  matcher: ["/admin/:path*", "/api/admin/:path*", "/dashboard/:path*", "/api/user/:path*"],
};
