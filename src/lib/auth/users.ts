/**
 * Contas de usuário do site. Usa a collection `users` do MongoDB quando
 * MONGODB_URI está definida; sem ela, guarda só em memória (desenvolvimento).
 * Só roda no servidor (Server Actions e Server Components).
 */
import { randomUUID } from "node:crypto";
import { MongoServerError } from "mongodb";
import { memoryData } from "../../../server/db/memory.mts";
import type { UserDoc, UserRole } from "../../../server/db/schema.mts";
import { database } from "../db";

export type { UserRole };

export interface User {
  id: string;
  email: string;
  name: string;
  playerKey: string;
  passwordHash: string;
  /** Papel gravado na conta (veja `effectiveRole`, que também considera ADMIN_EMAILS). */
  role: UserRole;
  disabled: boolean;
  sessionsValidAfter: Date | null;
  createdAt: Date;
  lastLoginAt: Date | null;
}

export class EmailTakenError extends Error {
  constructor() {
    super("E-mail já cadastrado");
  }
}

const KEY_PATTERN = /^[A-Za-z0-9-]{16,64}$/;

export const DEFAULT_ADMIN_EMAIL = "leroapp@admin.com";
// Somente o hash da senha inicial; a senha nunca é enviada ao cliente.
const DEFAULT_ADMIN_PASSWORD_HASH = "scrypt$16384$8$1$XBmFrg_lIOKFOkM8BmQjiQ$JnZUNPmmhSKP8h4V0FGZGzfUJ3GkqoeNUMa5fO2qcKwjWvEOS1XYyc7QT459-OgeZr-mu2VSv1pybNjtKC_EMA";

/** Reserva a conta antes de qualquer login/cadastro, inclusive sem MongoDB. */
async function ensureDefaultAdmin(): Promise<void> {
  const doc: UserDoc = {
    _id: randomUUID(),
    email: DEFAULT_ADMIN_EMAIL,
    name: "Admin Lero",
    playerKey: randomUUID(),
    passwordHash: DEFAULT_ADMIN_PASSWORD_HASH,
    role: "admin",
    disabled: false,
    createdAt: new Date(),
    lastLoginAt: null,
  };
  const db = database();
  if (!db) {
    const users = memoryData().users;
    if (![...users.values()].some((user) => user.email === DEFAULT_ADMIN_EMAIL)) users.set(doc._id, doc);
    return;
  }
  try {
    await (await db).users.updateOne({ email: DEFAULT_ADMIN_EMAIL }, { $setOnInsert: doc }, { upsert: true });
  } catch (err) {
    // Outro processo pode ter criado a mesma conta durante o upsert.
    if (!(err instanceof MongoServerError) || err.code !== 11000 || !err.keyPattern?.email) throw err;
  }
}

export const toUser = (doc: UserDoc): User => ({
  id: doc._id,
  email: doc.email,
  name: doc.name,
  playerKey: doc.playerKey,
  passwordHash: doc.passwordHash,
  role: doc.role === "admin" ? "admin" : "user",
  disabled: doc.disabled === true,
  sessionsValidAfter: doc.sessionsValidAfter ?? null,
  createdAt: doc.createdAt,
  lastLoginAt: doc.lastLoginAt ?? null,
});

export const normalizeEmail = (email: string) => email.trim().toLowerCase();

/** E-mails em ADMIN_EMAILS (separados por vírgula) são sempre admin: é assim que se cria o primeiro. */
export function envAdminEmails(): Set<string> {
  return new Set(
    (process.env.ADMIN_EMAILS ?? "")
      .split(",")
      .map(normalizeEmail)
      .filter(Boolean),
  );
}

export const isDefaultAdmin = (user: Pick<User, "email">) => normalizeEmail(user.email) === DEFAULT_ADMIN_EMAIL;
export const isEnvAdmin = (user: Pick<User, "email">) => isDefaultAdmin(user) || envAdminEmails().has(user.email);

export function effectiveRole(user: Pick<User, "email" | "role">): UserRole {
  return user.role === "admin" || isEnvAdmin(user) ? "admin" : "user";
}

export async function findUserByEmail(email: string): Promise<User | null> {
  await ensureDefaultAdmin();
  const normalized = normalizeEmail(email);
  const db = database();
  if (!db) {
    const doc = [...memoryData().users.values()].find((u) => u.email === normalized);
    return doc ? toUser(doc) : null;
  }
  const doc = await (await db).users.findOne({ email: normalized });
  return doc ? toUser(doc) : null;
}

export async function findUserById(id: string): Promise<User | null> {
  await ensureDefaultAdmin();
  const db = database();
  const doc = db ? await (await db).users.findOne({ _id: id }) : memoryData().users.get(id);
  return doc ? toUser(doc) : null;
}

export async function touchLogin(userId: string): Promise<void> {
  await updateUser(userId, { lastLoginAt: new Date() });
}

/** Altera campos da conta. Devolve false se ela não existe. */
export async function updateUser(
  userId: string,
  patch: Partial<Pick<UserDoc, "name" | "passwordHash" | "role" | "disabled" | "sessionsValidAfter" | "lastLoginAt">>,
): Promise<boolean> {
  const user = await findUserById(userId);
  if (user && isDefaultAdmin(user) && (patch.role === "user" || patch.disabled === true)) return false;
  const db = database();
  if (!db) {
    const doc = memoryData().users.get(userId);
    if (doc) Object.assign(doc, patch);
    return Boolean(doc);
  }
  const result = await (await db).users.updateOne({ _id: userId }, { $set: patch });
  return result.matchedCount > 0;
}

/** Apaga só a conta (carteira e perfil são apagados pelo servidor do jogo). */
export async function deleteUserAccount(userId: string): Promise<boolean> {
  const user = await findUserById(userId);
  if (user && isDefaultAdmin(user)) return false;
  const db = database();
  if (!db) return memoryData().users.delete(userId);
  const result = await (await db).users.deleteOne({ _id: userId });
  return result.deletedCount > 0;
}

/**
 * Cria a conta. `legacyKey` é a chave de carteira que o navegador usava antes do
 * login: se for válida e nenhuma conta a usar ainda, a conta herda as Lerocoins dela.
 */
export async function createUser(input: {
  email: string;
  name: string;
  passwordHash: string;
  legacyKey?: string | null;
}): Promise<User> {
  await ensureDefaultAdmin();
  const now = new Date();
  const base = {
    _id: randomUUID(),
    email: normalizeEmail(input.email),
    name: input.name,
    passwordHash: input.passwordHash,
    createdAt: now,
    lastLoginAt: now,
  };
  const legacy = input.legacyKey && KEY_PATTERN.test(input.legacyKey) ? input.legacyKey : null;

  const db = database();
  if (!db) {
    const users = memoryData().users;
    const all = [...users.values()];
    if (all.some((u) => u.email === base.email)) throw new EmailTakenError();
    const playerKey = legacy && !all.some((u) => u.playerKey === legacy) ? legacy : randomUUID();
    const doc: UserDoc = { ...base, playerKey };
    users.set(doc._id, doc);
    return toUser(doc);
  }

  const users = (await db).users;
  for (const playerKey of legacy ? [legacy, randomUUID()] : [randomUUID()]) {
    const doc: UserDoc = { ...base, playerKey };
    try {
      await users.insertOne(doc);
      return toUser(doc);
    } catch (err) {
      if (!(err instanceof MongoServerError) || err.code !== 11000) throw err;
      if (err.keyPattern?.email) throw new EmailTakenError();
      // Chave antiga já pertence a outra conta: tenta de novo com uma nova.
    }
  }
  throw new Error("Não foi possível criar a conta.");
}
