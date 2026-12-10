/**
 * Porta de entrada: o escritório (/) e o admin exigem login; quem já está logado
 * não vê as telas de login/cadastro. É só o primeiro filtro (confere a assinatura
 * do cookie, sem banco): as páginas e as Server Actions conferem a conta e o papel.
 */
import { NextResponse, type NextRequest } from "next/server";
import { hasValidSessionToken, SESSION_COOKIE } from "@/lib/auth/cookie";

const AUTH_PAGES = new Set(["/login", "/cadastro"]);

export function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl;
  const loggedIn = hasValidSessionToken(request.cookies.get(SESSION_COOKIE)?.value);

  if (AUTH_PAGES.has(pathname)) {
    return loggedIn ? NextResponse.redirect(new URL("/", request.url)) : NextResponse.next();
  }
  if (!loggedIn) {
    const response = NextResponse.redirect(new URL("/login", request.url));
    // Cookie vencido ou adulterado: limpa para não ficar reenviando.
    if (request.cookies.has(SESSION_COOKIE)) response.cookies.delete(SESSION_COOKIE);
    return response;
  }
  return NextResponse.next();
}

export const config = {
  matcher: ["/", "/login", "/cadastro", "/admin"],
};
