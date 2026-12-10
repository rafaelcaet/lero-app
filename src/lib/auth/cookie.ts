/**
 * Nome do cookie de sessão e conferência só da assinatura (sem banco). Leve de
 * propósito: é o que o proxy importa. A conferência completa fica em ./session.
 */
import { verifyToken } from "./token";

export const SESSION_COOKIE = "lero_session";

/** Assinatura e validade do cookie, sem consultar a conta (primeiro filtro, no proxy). */
export function hasValidSessionToken(token: string | undefined): boolean {
  return verifyToken(token, "session") !== null;
}
