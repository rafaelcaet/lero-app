/**
 * MongoDB do site (Server Actions e Server Components). Sem MONGODB_URI devolve
 * null e quem chama usa os dados em memória (server/db/memory.mts).
 */
import { MongoClient } from "mongodb";
import { collections, USER_INDEXES, type Collections } from "../../server/db/schema.mts";

// Conexão reaproveitada entre requisições (e entre recargas do dev server).
const g = globalThis as typeof globalThis & { __leroWebDb?: Promise<Collections> };

let warnedMemory = false;

async function connect(uri: string): Promise<Collections> {
  const client = new MongoClient(uri, { serverSelectionTimeoutMS: 10_000, appName: "lero-web" });
  await client.connect();
  const c = collections(client.db(process.env.MONGODB_DB?.trim() || "lero"));
  await c.users.createIndexes(USER_INDEXES);
  return c;
}

/** Collections do banco, ou null quando os dados ficam só em memória. */
export function database(): Promise<Collections> | null {
  const uri = process.env.MONGODB_URI?.trim();
  if (!uri) {
    if (!warnedMemory) {
      warnedMemory = true;
      console.warn("[db] MONGODB_URI não definida: contas e dados do admin só em memória (somem ao reiniciar).");
    }
    return null;
  }
  g.__leroWebDb ??= connect(uri).catch((err) => {
    g.__leroWebDb = undefined; // tenta de novo na próxima requisição
    throw err;
  });
  return g.__leroWebDb;
}
