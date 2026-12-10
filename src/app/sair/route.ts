/**
 * Sai sem formulário: apaga o cookie e volta ao login. As páginas mandam para cá
 * quando o cookie ainda é válido mas a conta não aceita mais a sessão (excluída,
 * bloqueada ou com as sessões encerradas pelo admin); sem isso o proxy, que só
 * confere a assinatura, ficaria mandando de volta para a página.
 */
import { NextResponse, type NextRequest } from "next/server";
import { SESSION_COOKIE } from "@/lib/auth/cookie";

export function GET(request: NextRequest) {
  const response = NextResponse.redirect(new URL("/login", request.url));
  response.cookies.delete(SESSION_COOKIE);
  return response;
}
