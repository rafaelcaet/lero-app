/**
 * Sessão do site (cookie httpOnly assinado). Só no servidor: Server Components,
 * Server Actions e o proxy (src/proxy.ts).
 *
 * O cookie prova quem é; a conta no banco diz se ainda vale (não foi excluída,
 * bloqueada nem teve as sessões encerradas pelo admin) e qual o papel atual.
 */
import { cookies } from "next/headers";
import { connection } from "next/server";
import { accountAccepts } from "../../../server/db/schema.mts";
import { SESSION_COOKIE } from "./cookie";
import { GAME_TICKET_TTL_S, SESSION_TTL_S, signToken, verifyToken } from "./token";
import { effectiveRole, findUserById, type User, type UserRole } from "./users";

export { SESSION_COOKIE };

export interface Session {
  userId: string;
  name: string;
  email: string;
  role: UserRole;
  /** Chave do jogador (carteira). Só no servidor: não vai para o navegador. */
  playerKey: string;
}

/** Sessão atual ou null. Lê o cookie e a conta: chame dentro de um <Suspense>. */
export async function getSession(): Promise<Session | null> {
  const token = (await cookies()).get(SESSION_COOKIE)?.value;
  // A validação compara a expiração com o relógio (Date.now): só no request real,
  // nunca na pré-renderização do App Shell, onde o cookie já é legível.
  await connection();
  const payload = verifyToken(token, "session");
  if (!payload) return null;
  const user = await findUserById(payload.sub);
  if (!user || !accountAccepts(user, (payload.exp - SESSION_TTL_S) * 1000)) return null;
  return { userId: user.id, name: user.name, email: user.email, role: effectiveRole(user), playerKey: user.playerKey };
}

export async function startSession(user: Pick<User, "id" | "name" | "playerKey">): Promise<void> {
  const token = signToken({ kind: "session", sub: user.id, key: user.playerKey, name: user.name }, SESSION_TTL_S);
  (await cookies()).set(SESSION_COOKIE, token, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    maxAge: SESSION_TTL_S,
  });
}

export async function endSession(): Promise<void> {
  (await cookies()).delete(SESSION_COOKIE);
}

/** Ingresso de curta duração para o servidor do jogo, que pode estar em outro domínio. */
export function createGameTicket(session: Session): string {
  return signToken({ kind: "game", sub: session.userId, key: session.playerKey, name: session.name }, GAME_TICKET_TTL_S);
}
