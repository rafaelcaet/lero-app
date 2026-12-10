/**
 * Collections do MongoDB: formato dos documentos, validação ($jsonSchema) e índices.
 *
 * `ensureSchema()` é idempotente: cria o que falta e atualiza validadores e índices
 * do que já existe. Roda sempre que o servidor sobe (e em `pnpm db:setup`).
 *
 * A "chave do jogador" (`playerKey`) identifica carteira, perfil e histórico. Cada
 * conta (`users`) tem a sua; contas criadas num navegador que já jogava antes do
 * login herdam a chave antiga (`lero:wallet-key`), para não perder as Lerocoins.
 * Ela fica só no servidor e no banco, nunca é enviada a outros jogadores.
 */
import type { Collection, Db, Document, IndexDescription } from "mongodb";
import type { Appearance } from "../../src/shared/appearance.ts";
import { COSTUME_IDS, type CostumeId, type PetKind, type RideKind, type ShopItemId } from "../../src/shared/shop.ts";

export type UserRole = "user" | "admin";

// --- documentos -----------------------------------------------------------

/** `users`: contas de login (e-mail e senha). */
export interface UserDoc {
  _id: string;
  /** Sempre em minúsculas. Único. */
  email: string;
  name: string;
  /** "scrypt$N$r$p$salt$hash" (veja src/lib/auth/password.ts). */
  passwordHash: string;
  /** Chave do jogador desta conta. Única. */
  playerKey: string;
  createdAt: Date;
  lastLoginAt: Date | null;
  /** Ausente = "user". Quem está em ADMIN_EMAILS é admin mesmo sem o campo. */
  role?: UserRole;
  /** Conta bloqueada pelo admin: não entra no site nem no jogo. */
  disabled?: boolean;
  /** Sessões e ingressos emitidos antes disso não valem mais (logout forçado). */
  sessionsValidAfter?: Date | null;
}

/** `players`: perfil de cada jogador (um por chave de navegador). */
export interface PlayerDoc {
  _id: string; // playerKey
  name: string;
  appearance: Appearance;
  /** Onde estava ao sair do escritório. */
  lastPosition: { x: number; y: number } | null;
  /** Tempo total conectado (ms), somado a cada sessão encerrada. */
  totalOnlineMs: number;
  createdAt: Date;
  lastSeenAt: Date;
}

export interface RentalDoc {
  item: ShopItemId;
  expiresAt: Date;
  pet?: PetKind;
}

export interface OwnedItemDoc {
  item: ShopItemId;
  pet?: PetKind;
}

/** `wallets`: Lerocoins, aluguéis ativos, itens comprados e veículo em uso. */
export interface WalletDoc {
  _id: string; // playerKey
  coins: number;
  rentals: RentalDoc[];
  /** Itens comprados. Ausente em carteiras gravadas antes da compra existir. */
  owned?: OwnedItemDoc[];
  ride: RideKind | null;
  /** Fantasia vestida. Ausente em carteiras gravadas antes das fantasias. */
  costume?: CostumeId | null;
  updatedAt: Date;
}

/** `purchases`: histórico da loja (um documento por aluguel, renovação ou compra). */
export interface PurchaseDoc {
  _id: string;
  playerKey: string;
  /** Item da loja ou "jukebox" (sessão de 1 hora na jukebox). */
  item: ShopItemId | "jukebox";
  pet: PetKind | null;
  price: number;
  /** "new" = aluguel novo; "extend" = mais uma hora num aluguel ativo; "buy" = compra definitiva. */
  kind: "new" | "extend" | "buy";
  /** Fim do aluguel depois desta compra (null na compra definitiva, que não expira). */
  expiresAt: Date | null;
  /** Saldo depois da compra. */
  coinsAfter: number;
  createdAt: Date;
}

/** `chat_messages`: mensagens do chat de cada mesa. */
export interface ChatMessageDoc {
  _id: string;
  tableId: string;
  playerKey: string;
  /** Id da conexão de quem enviou (o que os clientes conhecem). */
  fromId: string;
  fromName: string;
  text: string;
  createdAt: Date;
}

/** `direct_messages`: mensagens diretas (DMs) entre dois jogadores. */
export interface DirectMessageDoc {
  _id: string;
  fromKey: string;
  toKey: string;
  fromName: string;
  toName: string;
  text: string;
  createdAt: Date;
}

/** `sessions`: cada entrada no escritório (da conexão até a saída). */
export interface SessionDoc {
  _id: string;
  playerKey: string;
  /** Id da conexão durante a sessão. */
  connectionId: string;
  name: string;
  connectedAt: Date;
  disconnectedAt: Date | null;
  durationMs: number | null;
}

/**
 * `admin_actions`: o que os admins fizeram (histórico) e, ao mesmo tempo, a fila
 * de tarefas para o servidor do jogo. O servidor do jogo é o único que mexe nas
 * carteiras (ele as mantém em memória e regrava no banco), então dar moedas,
 * expulsar alguém ou apagar um jogador entram aqui como "pending" e ele aplica.
 * Ações que só mexem na conta (papel, nome, senha) já entram como "done".
 */
export type AdminActionType =
  | "grant-coins"
  | "set-earning"
  | "set-role"
  | "block"
  | "unblock"
  | "end-sessions"
  | "reset-password"
  | "rename"
  | "delete-user";

export type AdminActionStatus = "pending" | "processing" | "done" | "failed";

export interface AdminActionDoc {
  _id: string;
  type: AdminActionType;
  status: AdminActionStatus;
  /** Admin que fez a ação. */
  actorId: string;
  actorName: string;
  /** Conta afetada (null em ajustes gerais, como o ganho por tempo). */
  targetUserId: string | null;
  targetName: string | null;
  targetKey: string | null;
  /** grant-coins: quantidade (negativa remove). */
  amount: number | null;
  /** Texto curto para o histórico (ex.: "admin", "1 a cada 10 segundos"). */
  detail: string | null;
  /** grant-coins: saldo depois de aplicar. */
  coinsAfter: number | null;
  error: string | null;
  createdAt: Date;
  doneAt: Date | null;
}

/** `settings`: ajustes do jogo editáveis pelo admin (um documento por assunto). */
export interface EarningSettingsDoc {
  _id: "earning";
  coins: number;
  intervalMs: number;
  updatedAt: Date;
  updatedBy: string | null;
}

export type SettingsDoc = EarningSettingsDoc;

/** A conta aceita uma sessão (ou ingresso do jogo) emitida em `issuedAtMs`? */
export function accountAccepts(user: Pick<UserDoc, "disabled" | "sessionsValidAfter">, issuedAtMs: number): boolean {
  if (user.disabled) return false;
  return !user.sessionsValidAfter || issuedAtMs >= user.sessionsValidAfter.getTime();
}

export interface Collections {
  users: Collection<UserDoc>;
  players: Collection<PlayerDoc>;
  wallets: Collection<WalletDoc>;
  purchases: Collection<PurchaseDoc>;
  chatMessages: Collection<ChatMessageDoc>;
  directMessages: Collection<DirectMessageDoc>;
  sessions: Collection<SessionDoc>;
  adminActions: Collection<AdminActionDoc>;
  settings: Collection<SettingsDoc>;
}

export const COLLECTION_NAMES = {
  users: "users",
  players: "players",
  wallets: "wallets",
  purchases: "purchases",
  chatMessages: "chat_messages",
  directMessages: "direct_messages",
  sessions: "sessions",
  adminActions: "admin_actions",
  settings: "settings",
} as const satisfies Record<keyof Collections, string>;

export function collections(db: Db): Collections {
  return {
    users: db.collection<UserDoc>(COLLECTION_NAMES.users),
    players: db.collection<PlayerDoc>(COLLECTION_NAMES.players),
    wallets: db.collection<WalletDoc>(COLLECTION_NAMES.wallets),
    purchases: db.collection<PurchaseDoc>(COLLECTION_NAMES.purchases),
    chatMessages: db.collection<ChatMessageDoc>(COLLECTION_NAMES.chatMessages),
    directMessages: db.collection<DirectMessageDoc>(COLLECTION_NAMES.directMessages),
    sessions: db.collection<SessionDoc>(COLLECTION_NAMES.sessions),
    adminActions: db.collection<AdminActionDoc>(COLLECTION_NAMES.adminActions),
    settings: db.collection<SettingsDoc>(COLLECTION_NAMES.settings),
  };
}

// --- validação e índices ---------------------------------------------------

const str = { bsonType: "string" };
const date = { bsonType: "date" };
// O driver grava inteiros fora da faixa de 32 bits como double: aceita os três.
const nonNegative = { bsonType: ["int", "long", "double"], minimum: 0 };
const shopItem = { enum: ["bike", "car", "pet", ...COSTUME_IDS] };
const petKind = { enum: ["pikachu", "squirtle", "charmander", "bulbasaur"] };

interface CollectionSpec {
  validator: Document;
  indexes: IndexDescription[];
}

/** Índices de `users` (exportados para o site garantir os únicos ao conectar). */
export const USER_INDEXES: IndexDescription[] = [
  { key: { email: 1 }, name: "email_unique", unique: true },
  { key: { playerKey: 1 }, name: "playerKey_unique", unique: true },
];

const SPECS: Record<keyof Collections, CollectionSpec> = {
  users: {
    validator: {
      bsonType: "object",
      required: ["_id", "email", "name", "passwordHash", "playerKey", "createdAt"],
      properties: {
        _id: str,
        email: { bsonType: "string", maxLength: 254 },
        name: { bsonType: "string", maxLength: 64 },
        passwordHash: str,
        playerKey: str,
        createdAt: date,
        lastLoginAt: { bsonType: ["date", "null"] },
        // Fora de `required`: contas antigas não têm os campos.
        role: { enum: ["user", "admin"] },
        disabled: { bsonType: "bool" },
        sessionsValidAfter: { bsonType: ["date", "null"] },
      },
    },
    indexes: USER_INDEXES,
  },
  players: {
    validator: {
      bsonType: "object",
      required: ["_id", "name", "appearance", "totalOnlineMs", "createdAt", "lastSeenAt"],
      properties: {
        _id: str,
        name: { bsonType: "string", maxLength: 64 },
        appearance: { bsonType: "object" },
        lastPosition: {
          bsonType: ["object", "null"],
          required: ["x", "y"],
          properties: { x: { bsonType: "number" }, y: { bsonType: "number" } },
        },
        totalOnlineMs: nonNegative,
        createdAt: date,
        lastSeenAt: date,
      },
    },
    indexes: [{ key: { lastSeenAt: -1 }, name: "lastSeenAt" }],
  },
  wallets: {
    validator: {
      bsonType: "object",
      required: ["_id", "coins", "rentals", "ride", "updatedAt"],
      properties: {
        _id: str,
        coins: nonNegative,
        rentals: {
          bsonType: "array",
          items: {
            bsonType: "object",
            required: ["item", "expiresAt"],
            properties: { item: shopItem, expiresAt: date, pet: petKind },
          },
        },
        // Fora de `required`: carteiras antigas não têm o campo.
        owned: {
          bsonType: "array",
          items: {
            bsonType: "object",
            required: ["item"],
            properties: { item: shopItem, pet: petKind },
          },
        },
        ride: { enum: ["bike", "car", null] },
        // Fora de `required`: carteiras antigas não têm o campo.
        costume: { enum: [...COSTUME_IDS, null] },
        updatedAt: date,
      },
    },
    indexes: [{ key: { coins: -1 }, name: "coins" }],
  },
  purchases: {
    validator: {
      bsonType: "object",
      required: ["_id", "playerKey", "item", "price", "kind", "expiresAt", "coinsAfter", "createdAt"],
      properties: {
        _id: str,
        playerKey: str,
        item: { enum: [...shopItem.enum, "jukebox"] },
        pet: { enum: [...petKind.enum, null] },
        price: nonNegative,
        kind: { enum: ["new", "extend", "buy"] },
        expiresAt: { bsonType: ["date", "null"] },
        coinsAfter: nonNegative,
        createdAt: date,
      },
    },
    indexes: [
      { key: { playerKey: 1, createdAt: -1 }, name: "playerKey_createdAt" },
      { key: { item: 1, createdAt: -1 }, name: "item_createdAt" },
    ],
  },
  chatMessages: {
    validator: {
      bsonType: "object",
      required: ["_id", "tableId", "playerKey", "fromId", "fromName", "text", "createdAt"],
      properties: {
        _id: str,
        tableId: str,
        playerKey: str,
        fromId: str,
        fromName: str,
        text: { bsonType: "string", maxLength: 2000 },
        createdAt: date,
      },
    },
    indexes: [
      { key: { tableId: 1, createdAt: -1 }, name: "tableId_createdAt" },
      { key: { playerKey: 1, createdAt: -1 }, name: "playerKey_createdAt" },
    ],
  },
  directMessages: {
    validator: {
      bsonType: "object",
      required: ["_id", "fromKey", "toKey", "fromName", "toName", "text", "createdAt"],
      properties: {
        _id: str,
        fromKey: str,
        toKey: str,
        fromName: str,
        toName: str,
        text: { bsonType: "string", maxLength: 4000 },
        createdAt: date,
      },
    },
    indexes: [
      { key: { fromKey: 1, toKey: 1, createdAt: -1 }, name: "fromKey_toKey_createdAt" },
      { key: { toKey: 1, createdAt: -1 }, name: "toKey_createdAt" },
    ],
  },
  sessions: {
    validator: {
      bsonType: "object",
      required: ["_id", "playerKey", "connectionId", "name", "connectedAt"],
      properties: {
        _id: str,
        playerKey: str,
        connectionId: str,
        name: str,
        connectedAt: date,
        disconnectedAt: { bsonType: ["date", "null"] },
        durationMs: { bsonType: ["int", "long", "double", "null"], minimum: 0 },
      },
    },
    indexes: [
      { key: { playerKey: 1, connectedAt: -1 }, name: "playerKey_connectedAt" },
      { key: { connectedAt: -1 }, name: "connectedAt" },
    ],
  },
  adminActions: {
    validator: {
      bsonType: "object",
      required: ["_id", "type", "status", "actorId", "actorName", "createdAt"],
      properties: {
        _id: str,
        type: {
          enum: [
            "grant-coins",
            "set-earning",
            "set-role",
            "block",
            "unblock",
            "end-sessions",
            "reset-password",
            "rename",
            "delete-user",
          ],
        },
        status: { enum: ["pending", "processing", "done", "failed"] },
        actorId: str,
        actorName: str,
        targetUserId: { bsonType: ["string", "null"] },
        targetName: { bsonType: ["string", "null"] },
        targetKey: { bsonType: ["string", "null"] },
        amount: { bsonType: ["int", "long", "double", "null"] },
        detail: { bsonType: ["string", "null"] },
        coinsAfter: { bsonType: ["int", "long", "double", "null"] },
        error: { bsonType: ["string", "null"] },
        createdAt: date,
        doneAt: { bsonType: ["date", "null"] },
      },
    },
    indexes: [
      { key: { status: 1, createdAt: 1 }, name: "status_createdAt" },
      { key: { createdAt: -1 }, name: "createdAt" },
    ],
  },
  settings: {
    validator: {
      bsonType: "object",
      required: ["_id", "updatedAt"],
      properties: {
        _id: str,
        coins: nonNegative,
        intervalMs: nonNegative,
        updatedAt: date,
        updatedBy: { bsonType: ["string", "null"] },
      },
    },
    indexes: [],
  },
};

/** Cria (ou atualiza) as collections, os validadores e os índices. */
export async function ensureSchema(db: Db): Promise<void> {
  const existing = new Set((await db.listCollections({}, { nameOnly: true }).toArray()).map((c) => c.name));

  for (const [key, spec] of Object.entries(SPECS) as Array<[keyof Collections, CollectionSpec]>) {
    const name = COLLECTION_NAMES[key];
    const validation = {
      validator: { $jsonSchema: spec.validator },
      validationLevel: "moderate" as const,
      validationAction: "error" as const,
    };
    if (!existing.has(name)) await db.createCollection(name, validation);
    else {
      try {
        await db.command({ collMod: name, ...validation });
      } catch (err) {
        // Usuários só com permissão de leitura/escrita não podem rodar collMod: segue com o validador atual.
        console.warn(`[db] não foi possível atualizar o validador de "${name}": ${(err as Error).message}`);
      }
    }
    if (spec.indexes.length > 0) await db.collection(name).createIndexes(spec.indexes);
  }
}
