"use server";

import { refresh } from "next/cache";
import { recordAdminAction, saveEarning } from "@/lib/admin/data";
import { hashPassword } from "@/lib/auth/password";
import { getSession, type Session } from "@/lib/auth/session";
import { deleteUserAccount, findUserById, isDefaultAdmin, isEnvAdmin, updateUser, type User } from "@/lib/auth/users";
import { LIMITS } from "@/shared/protocol";
import { describeEarning, EARNING_LIMITS } from "@/shared/shop";

export interface AdminFormState {
  ok?: string;
  error?: string;
  /** Muda a cada envio, para a mensagem reaparecer mesmo se o texto for igual. */
  at?: number;
}

// Arquivo "use server" só pode exportar funções assíncronas: constantes ficam internas.
const PASSWORD_MIN = 8;
const PASSWORD_MAX = 128;
const COINS_MAX = 1_000_000;

const ok = (message: string): AdminFormState => {
  refresh();
  return { ok: message, at: Date.now() };
};
const fail = (message: string): AdminFormState => ({ error: message, at: Date.now() });

const text = (form: FormData, key: string) => {
  const value = form.get(key);
  return typeof value === "string" ? value : "";
};

/** Toda ação confere de novo: sessão válida e papel admin (lido do banco agora). */
async function requireAdmin(): Promise<Session | null> {
  const session = await getSession();
  return session?.role === "admin" ? session : null;
}

const actorOf = (session: Session) => ({ userId: session.userId, name: session.name });

/** Admin + conta alvo existente (e, se `notSelf`, diferente de quem faz a ação). */
async function adminAndTarget(
  form: FormData,
  notSelf: string | null,
): Promise<{ admin: Session; target: User } | AdminFormState> {
  const admin = await requireAdmin();
  if (!admin) return fail("Acesso negado.");
  const target = await findUserById(text(form, "userId"));
  if (!target) return fail("Conta não encontrada (talvez já tenha sido excluída).");
  if (notSelf && target.id === admin.userId) return fail(notSelf);
  return { admin, target };
}

/** Agora, arredondado ao segundo (a precisão dos tokens): sessões emitidas antes deixam de valer. */
const revokeNow = () => new Date(Math.floor(Date.now() / 1000) * 1000);

const coinFormat = new Intl.NumberFormat("pt-BR");

export async function grantCoins(_prev: AdminFormState, form: FormData): Promise<AdminFormState> {
  const r = await adminAndTarget(form, null);
  if (!("admin" in r)) return r;
  const raw = Number(text(form, "amount"));
  if (!Number.isInteger(raw) || raw <= 0 || raw > COINS_MAX) {
    return fail(`Digite um número inteiro entre 1 e ${coinFormat.format(COINS_MAX)}.`);
  }
  const amount = text(form, "mode") === "remove" ? -raw : raw;
  await recordAdminAction({ type: "grant-coins", status: "pending", actor: actorOf(r.admin), target: r.target, amount });
  return ok(
    amount > 0
      ? `+${coinFormat.format(amount)} Lerocoins para ${r.target.name}. O saldo atualiza em alguns segundos.`
      : `−${coinFormat.format(-amount)} Lerocoins de ${r.target.name}. O saldo atualiza em alguns segundos.`,
  );
}

export async function updateEarning(_prev: AdminFormState, form: FormData): Promise<AdminFormState> {
  const admin = await requireAdmin();
  if (!admin) return fail("Acesso negado.");
  const coins = Number(text(form, "coins"));
  const seconds = Number(text(form, "seconds"));
  if (!Number.isInteger(coins) || coins < 0 || coins > EARNING_LIMITS.coinsMax) {
    return fail(`Moedas: um inteiro de 0 a ${coinFormat.format(EARNING_LIMITS.coinsMax)}.`);
  }
  const minS = EARNING_LIMITS.intervalMinMs / 1000;
  const maxS = EARNING_LIMITS.intervalMaxMs / 1000;
  if (!Number.isInteger(seconds) || seconds < minS || seconds > maxS) {
    return fail(`Intervalo: um inteiro de ${minS} a ${coinFormat.format(maxS)} segundos.`);
  }
  const rate = { coins, intervalMs: seconds * 1000 };
  await saveEarning(rate, admin.userId);
  // O servidor do jogo recarrega o valor e avisa quem está online.
  await recordAdminAction({ type: "set-earning", status: "pending", actor: actorOf(admin), detail: describeEarning(rate) });
  return ok(`Agora cada jogador ganha ${describeEarning(rate)} online.`);
}

export async function setUserRole(_prev: AdminFormState, form: FormData): Promise<AdminFormState> {
  const r = await adminAndTarget(form, "Você não pode mudar o seu próprio papel.");
  if (!("admin" in r)) return r;
  const role = text(form, "role") === "admin" ? "admin" : "user";
  if (role === "user" && isDefaultAdmin(r.target)) return fail("O administrador padrão é permanente.");
  if (role === "user" && isEnvAdmin(r.target)) {
    return fail("Esta conta é admin pela variável ADMIN_EMAILS: tire o e-mail de lá para mudar.");
  }
  await updateUser(r.target.id, { role });
  await recordAdminAction({ type: "set-role", status: "done", actor: actorOf(r.admin), target: r.target, detail: role });
  return ok(role === "admin" ? `${r.target.name} agora é admin.` : `${r.target.name} não é mais admin.`);
}

export async function setUserBlocked(_prev: AdminFormState, form: FormData): Promise<AdminFormState> {
  const r = await adminAndTarget(form, "Você não pode bloquear a sua própria conta.");
  if (!("admin" in r)) return r;
  const blocked = text(form, "blocked") === "1";
  if (blocked && isDefaultAdmin(r.target)) return fail("O administrador padrão não pode ser bloqueado.");
  if (blocked) {
    await updateUser(r.target.id, { disabled: true, sessionsValidAfter: revokeNow() });
    // Derruba do escritório quem estiver online.
    await recordAdminAction({ type: "block", status: "pending", actor: actorOf(r.admin), target: r.target });
    return ok(`${r.target.name} foi bloqueado e desconectado.`);
  }
  await updateUser(r.target.id, { disabled: false });
  await recordAdminAction({ type: "unblock", status: "done", actor: actorOf(r.admin), target: r.target });
  return ok(`${r.target.name} pode entrar de novo.`);
}

export async function endUserSessions(_prev: AdminFormState, form: FormData): Promise<AdminFormState> {
  const r = await adminAndTarget(form, "Para sair da sua conta, use o botão Sair.");
  if (!("admin" in r)) return r;
  await updateUser(r.target.id, { sessionsValidAfter: revokeNow() });
  await recordAdminAction({ type: "end-sessions", status: "pending", actor: actorOf(r.admin), target: r.target });
  return ok(`Sessões de ${r.target.name} encerradas: vai precisar entrar de novo.`);
}

export async function resetUserPassword(_prev: AdminFormState, form: FormData): Promise<AdminFormState> {
  const r = await adminAndTarget(form, null);
  if (!("admin" in r)) return r;
  const password = text(form, "password");
  if (password.length < PASSWORD_MIN) return fail(`A senha precisa de pelo menos ${PASSWORD_MIN} caracteres.`);
  if (password.length > PASSWORD_MAX) return fail(`Use até ${PASSWORD_MAX} caracteres.`);
  const self = r.target.id === r.admin.userId;
  // Senha nova derruba as sessões abertas (menos a de quem troca a própria).
  await updateUser(r.target.id, {
    passwordHash: await hashPassword(password),
    ...(self ? {} : { sessionsValidAfter: revokeNow() }),
  });
  await recordAdminAction({
    type: "reset-password",
    status: self ? "done" : "pending",
    actor: actorOf(r.admin),
    target: r.target,
  });
  return ok(self ? "Sua senha foi trocada." : `Senha de ${r.target.name} redefinida. Passe a nova senha para a pessoa.`);
}

export async function renameUser(_prev: AdminFormState, form: FormData): Promise<AdminFormState> {
  const r = await adminAndTarget(form, null);
  if (!("admin" in r)) return r;
  const name = text(form, "name").trim().replace(/\s+/g, " ");
  if (!name) return fail("Digite um nome.");
  if (name.length > LIMITS.nameLength) return fail(`Use até ${LIMITS.nameLength} caracteres.`);
  if (name === r.target.name) return fail("O nome é o mesmo.");
  await updateUser(r.target.id, { name });
  await recordAdminAction({ type: "rename", status: "done", actor: actorOf(r.admin), target: r.target, detail: name });
  return ok(`${r.target.name} agora se chama ${name} (vale na próxima vez que entrar no escritório).`);
}

export async function deleteUser(_prev: AdminFormState, form: FormData): Promise<AdminFormState> {
  const r = await adminAndTarget(form, "Você não pode excluir a sua própria conta.");
  if (!("admin" in r)) return r;
  if (isDefaultAdmin(r.target)) return fail("O administrador padrão não pode ser excluído.");
  if (text(form, "confirm").trim().toLowerCase() !== r.target.email) {
    return fail("Para confirmar, digite o e-mail da conta.");
  }
  await deleteUserAccount(r.target.id);
  // O servidor do jogo desconecta a pessoa e apaga carteira e perfil.
  await recordAdminAction({
    type: "delete-user",
    status: "pending",
    actor: actorOf(r.admin),
    target: r.target,
    detail: r.target.email,
  });
  return ok(`Conta de ${r.target.name} excluída.`);
}
