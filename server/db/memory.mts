/**
 * Dados em memória compartilhados entre o site (Next) e o servidor do jogo quando
 * não há MONGODB_URI. Os dois rodam no mesmo processo em `pnpm dev`
 * (server/main.mts), mas em módulos separados: o ponto de encontro é o globalThis.
 * Com o servidor do jogo em outro processo (realtime-only), cada um tem os seus.
 */
import type { Wallet } from "../../src/shared/shop.ts";
import type { AdminActionDoc, EarningSettingsDoc, UserDoc } from "./schema.mts";

export interface MemoryData {
  users: Map<string, UserDoc>;
  /** Carteiras salvas (por playerKey). */
  wallets: Map<string, Wallet>;
  /** Tempo online somado de cada jogador (por playerKey). */
  onlineMs: Map<string, number>;
  adminActions: AdminActionDoc[];
  earning: EarningSettingsDoc | null;
}

const g = globalThis as typeof globalThis & { __leroMemory?: MemoryData };

export function memoryData(): MemoryData {
  g.__leroMemory ??= { users: new Map(), wallets: new Map(), onlineMs: new Map(), adminActions: [], earning: null };
  return g.__leroMemory;
}

/** O histórico em memória guarda só as últimas ações. */
export const MEMORY_ACTIONS_LIMIT = 500;
