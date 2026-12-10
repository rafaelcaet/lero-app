/**
 * Leituras e registros da página de admin. Só no servidor.
 *
 * Mudanças em carteiras passam pelo servidor do jogo (fila em `admin_actions`):
 * ele mantém as carteiras em memória e regravaria por cima de uma escrita direta.
 */
import { randomUUID } from "node:crypto";
import { MEMORY_ACTIONS_LIMIT, memoryData } from "../../../server/db/memory.mts";
import type { AdminActionDoc, AdminActionStatus, AdminActionType } from "../../../server/db/schema.mts";
import { sanitizeEarning, type EarningRate } from "@/shared/shop";
import { effectiveRole, isEnvAdmin, toUser, type User, type UserRole } from "@/lib/auth/users";
import { database } from "@/lib/db";

export interface AdminUserRow {
  id: string;
  name: string;
  email: string;
  role: UserRole;
  /** Admin padrão ou por ADMIN_EMAILS: o papel não pode ser tirado pela página. */
  envAdmin: boolean;
  disabled: boolean;
  createdAt: number;
  lastLoginAt: number | null;
  /** Saldo salvo (pode estar alguns segundos atrás de quem está online). */
  coins: number | null;
  totalOnlineMs: number;
  lastSeenAt: number | null;
}

export interface AdminUserList {
  users: AdminUserRow[];
  /** Total de contas que batem com a busca (a lista pode estar cortada). */
  total: number;
}

export interface AdminActionRow {
  id: string;
  type: AdminActionType;
  status: AdminActionStatus;
  actorName: string;
  targetName: string | null;
  amount: number | null;
  detail: string | null;
  coinsAfter: number | null;
  error: string | null;
  createdAt: number;
}

export interface EarningSettings extends EarningRate {
  updatedAt: number | null;
}

const USERS_LIMIT = 200;

const escapeRegex = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

function toRow(user: User, wallet: { coins: number } | undefined, player: { totalOnlineMs?: number; lastSeenAt?: Date } | undefined): AdminUserRow {
  return {
    id: user.id,
    name: user.name,
    email: user.email,
    role: effectiveRole(user),
    envAdmin: isEnvAdmin(user),
    disabled: user.disabled,
    createdAt: user.createdAt.getTime(),
    lastLoginAt: user.lastLoginAt?.getTime() ?? null,
    coins: wallet ? wallet.coins : null,
    totalOnlineMs: player?.totalOnlineMs ?? 0,
    lastSeenAt: player?.lastSeenAt?.getTime() ?? null,
  };
}

/** Contas (mais novas primeiro), com saldo e tempo online. `query` busca no nome e no e-mail. */
export async function listUsers(query: string): Promise<AdminUserList> {
  const q = query.trim().toLowerCase();
  const db = database();
  if (!db) {
    const mem = memoryData();
    const all = [...mem.users.values()]
      .filter((u) => !q || u.name.toLowerCase().includes(q) || u.email.includes(q))
      .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
    return {
      total: all.length,
      users: all.slice(0, USERS_LIMIT).map((doc) => {
        const user = toUser(doc);
        const wallet = mem.wallets.get(user.playerKey);
        return toRow(user, wallet, { totalOnlineMs: mem.onlineMs.get(user.playerKey) });
      }),
    };
  }

  const c = await db;
  const regex = q ? new RegExp(escapeRegex(q), "i") : null;
  const filter = regex ? { $or: [{ name: regex }, { email: regex }] } : {};
  const [docs, total] = await Promise.all([
    c.users.find(filter).sort({ createdAt: -1 }).limit(USERS_LIMIT).toArray(),
    c.users.countDocuments(filter),
  ]);
  const keys = docs.map((d) => d.playerKey);
  const [wallets, players] = await Promise.all([
    c.wallets.find({ _id: { $in: keys } }, { projection: { coins: 1 } }).toArray(),
    c.players.find({ _id: { $in: keys } }, { projection: { totalOnlineMs: 1, lastSeenAt: 1 } }).toArray(),
  ]);
  const walletByKey = new Map(wallets.map((w) => [w._id, w]));
  const playerByKey = new Map(players.map((p) => [p._id, p]));
  return {
    total,
    users: docs.map((doc) => toRow(toUser(doc), walletByKey.get(doc.playerKey), playerByKey.get(doc.playerKey))),
  };
}

export async function getEarning(): Promise<EarningSettings> {
  const db = database();
  const doc = db ? await (await db).settings.findOne({ _id: "earning" }) : memoryData().earning;
  return { ...sanitizeEarning(doc), updatedAt: doc?.updatedAt.getTime() ?? null };
}

export async function saveEarning(rate: EarningRate, updatedBy: string): Promise<void> {
  const doc = { _id: "earning" as const, ...sanitizeEarning(rate), updatedAt: new Date(), updatedBy };
  const db = database();
  if (!db) memoryData().earning = doc;
  else await (await db).settings.replaceOne({ _id: "earning" }, doc, { upsert: true });
}

export interface NewAdminAction {
  type: AdminActionType;
  /** "pending": o servidor do jogo ainda precisa aplicar. "done": já está feito. */
  status: "pending" | "done";
  actor: { userId: string; name: string };
  target?: Pick<User, "id" | "name" | "playerKey"> | null;
  amount?: number | null;
  detail?: string | null;
}

/** Registra no histórico e, se "pending", põe na fila do servidor do jogo. */
export async function recordAdminAction(input: NewAdminAction): Promise<void> {
  const now = new Date();
  const doc: AdminActionDoc = {
    _id: randomUUID(),
    type: input.type,
    status: input.status,
    actorId: input.actor.userId,
    actorName: input.actor.name,
    targetUserId: input.target?.id ?? null,
    targetName: input.target?.name ?? null,
    targetKey: input.target?.playerKey ?? null,
    amount: input.amount ?? null,
    detail: input.detail ?? null,
    coinsAfter: null,
    error: null,
    createdAt: now,
    doneAt: input.status === "done" ? now : null,
  };
  const db = database();
  if (db) {
    await (await db).adminActions.insertOne(doc);
    return;
  }
  const actions = memoryData().adminActions;
  actions.push(doc);
  if (actions.length > MEMORY_ACTIONS_LIMIT) actions.splice(0, actions.length - MEMORY_ACTIONS_LIMIT);
}

export async function listAdminActions(limit = 40): Promise<AdminActionRow[]> {
  const db = database();
  const docs = db
    ? await (await db).adminActions.find({}).sort({ createdAt: -1 }).limit(limit).toArray()
    : [...memoryData().adminActions].reverse().slice(0, limit);
  return docs.map((d) => ({
    id: d._id,
    type: d.type,
    status: d.status,
    actorName: d.actorName,
    targetName: d.targetName,
    amount: d.amount,
    detail: d.detail,
    coinsAfter: d.coinsAfter,
    error: d.error,
    createdAt: d.createdAt.getTime(),
  }));
}
