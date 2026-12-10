/**
 * Jukebox: regras, posição no mapa e tipos compartilhados entre cliente e servidor.
 * Só tipos e funções puras (importável pelo Node e pelo Next).
 *
 * Quem paga vira o "dono" da jukebox por 1 hora: escolhe músicas do YouTube, controla
 * o tempo e pausa. Ninguém mais pode usar a jukebox até o dono encerrar a sessão (ou
 * ela vencer). Quem entra na pista de dança (6 × 6 tiles) ouve a música e dança.
 */
import { TILE_SIZE } from "../game/constants.ts";

/** Preço de uma sessão na jukebox. */
export const JUKEBOX_PRICE = 550;
/** Duração de uma sessão paga. */
export const JUKEBOX_SESSION_MS = 60 * 60 * 1000;
/** Máximo de músicas esperando na fila. */
export const JUKEBOX_QUEUE_MAX = 20;
/** Tamanho máximo do texto da busca. */
export const JUKEBOX_QUERY_MAX = 100;
/** Intervalo mínimo entre duas buscas do mesmo jogador. */
export const JUKEBOX_SEARCH_COOLDOWN_MS = 1000;

/** Jukebox (2 × 2 tiles, encostada na parede de cima da sala). */
export const JUKEBOX_TILES = { x: 33, y: 2, w: 2, h: 2 } as const;
/** Pista de dança logo abaixo da jukebox (6 × 6 tiles). */
export const DANCE_FLOOR_TILES = { x: 31, y: 4, w: 6, h: 6 } as const;

/** Distância (px) entre os pés do jogador e a frente da jukebox para usá-la. */
export const JUKEBOX_INTERACT_DISTANCE = 36;
/** Folga extra que o servidor aceita (o cliente pede um pouco antes do limite). */
export const JUKEBOX_SERVER_DISTANCE = 72;

/** Dos pés (centro da hitbox) ao centro do sprite do personagem. Veja FEET_OFFSET_Y. */
const FEET_BELOW_SPRITE = 9;
/** Meia largura/altura da hitbox dos pés (16 × 10). */
const FEET_HALF = { x: 8, y: 5 } as const;

/** Ponto em frente à jukebox (onde o jogador fica para usá-la), em pixels. */
export const JUKEBOX_FRONT = {
  x: (JUKEBOX_TILES.x + JUKEBOX_TILES.w / 2) * TILE_SIZE,
  y: (JUKEBOX_TILES.y + JUKEBOX_TILES.h) * TILE_SIZE + 10,
} as const;

/** Retângulo da pista em pixels. */
export const DANCE_FLOOR_RECT = {
  x: DANCE_FLOOR_TILES.x * TILE_SIZE,
  y: DANCE_FLOOR_TILES.y * TILE_SIZE,
  w: DANCE_FLOOR_TILES.w * TILE_SIZE,
  h: DANCE_FLOOR_TILES.h * TILE_SIZE,
} as const;

/** Limites para o centro da hitbox (pés) ficar inteiro dentro da pista. */
export const DANCE_FEET_BOUNDS = {
  minX: DANCE_FLOOR_RECT.x + FEET_HALF.x,
  maxX: DANCE_FLOOR_RECT.x + DANCE_FLOOR_RECT.w - FEET_HALF.x,
  minY: DANCE_FLOOR_RECT.y + FEET_HALF.y,
  maxY: DANCE_FLOOR_RECT.y + DANCE_FLOOR_RECT.h - FEET_HALF.y,
} as const;

/** Os pés do personagem (posição do sprite x, y) estão na pista? `margin` amplia a área. */
export function onDanceFloor(x: number, y: number, margin = 0): boolean {
  const feetY = y + FEET_BELOW_SPRITE;
  const b = DANCE_FEET_BOUNDS;
  return x >= b.minX - margin && x <= b.maxX + margin && feetY >= b.minY - margin && feetY <= b.maxY + margin;
}

/** Prende a posição do sprite (x, y) para os pés ficarem dentro da pista. */
export function clampToDanceFloor(x: number, y: number): { x: number; y: number } {
  const b = DANCE_FEET_BOUNDS;
  const feetY = Math.min(b.maxY, Math.max(b.minY, y + FEET_BELOW_SPRITE));
  return { x: Math.min(b.maxX, Math.max(b.minX, x)), y: feetY - FEET_BELOW_SPRITE };
}

/** Distância dos pés (sprite x, y) até a frente da jukebox. */
export function distanceToJukebox(x: number, y: number): number {
  return Math.hypot(x - JUKEBOX_FRONT.x, y + FEET_BELOW_SPRITE - JUKEBOX_FRONT.y);
}

// --- músicas -----------------------------------------------------------------

export interface JukeboxVideo {
  /** Id do vídeo no YouTube (11 caracteres). */
  id: string;
  title: string;
  channel: string;
  /** Duração em ms. 0 = desconhecida (ex.: link colado ou transmissão ao vivo). */
  durationMs: number;
}

/** Música tocando. Posição atual = pausedAt (se pausada) ou agora − startedAt. */
export interface JukeboxTrack {
  video: JukeboxVideo;
  /** Relógio do servidor (ms) em que a posição 0 da música "aconteceu". */
  startedAt: number;
  /** Posição (ms) em que foi pausada; null = tocando. */
  pausedAt: number | null;
}

/** Estado público da jukebox (todos recebem). */
export interface JukeboxState {
  /** Id de conexão do dono, se estiver online (null se saiu do escritório). */
  ownerId: string | null;
  ownerName: string;
  /** Fim da sessão paga (relógio do servidor). */
  expiresAt: number;
  current: JukeboxTrack | null;
  queue: JukeboxVideo[];
}

export type JukeboxRejectReason =
  | "busy"
  | "no-coins"
  | "too-far"
  | "not-owner"
  | "invalid"
  | "queue-full"
  | "not-on-floor"
  | "inactive";

export const JUKEBOX_REJECT_TEXT: Record<JukeboxRejectReason, string> = {
  busy: "A jukebox já está em uso por outra pessoa.",
  "no-coins": "Lerocoins insuficientes.",
  "too-far": "Chegue mais perto da jukebox.",
  "not-owner": "Só quem está usando a jukebox pode fazer isso.",
  invalid: "Música inválida.",
  "queue-full": `A fila já tem ${JUKEBOX_QUEUE_MAX} músicas.`,
  "not-on-floor": "Entre na pista de dança.",
  inactive: "A jukebox está desligada.",
};

const VIDEO_ID = /^[A-Za-z0-9_-]{11}$/;

export const isVideoId = (v: unknown): v is string => typeof v === "string" && VIDEO_ID.test(v);

/** Id do vídeo a partir de um link do YouTube (ou do próprio id). */
export function parseYoutubeId(input: string): string | null {
  const text = input.trim();
  if (isVideoId(text)) return text;
  let url: URL;
  try {
    url = new URL(/^https?:\/\//i.test(text) ? text : `https://${text}`);
  } catch {
    return null;
  }
  const host = url.hostname.replace(/^(www\.|m\.|music\.)/, "");
  let id: string | null = null;
  if (host === "youtu.be") id = url.pathname.slice(1).split("/")[0];
  else if (host === "youtube.com" || host === "youtube-nocookie.com") {
    if (url.pathname === "/watch") id = url.searchParams.get("v");
    else {
      const match = url.pathname.match(/^\/(?:embed|shorts|live|v)\/([^/?#]+)/);
      id = match?.[1] ?? null;
    }
  }
  return isVideoId(id) ? id : null;
}

const MAX_DURATION_MS = 12 * 60 * 60 * 1000;

/** Aceita qualquer valor vindo da rede e devolve um vídeo válido (ou null). */
export function sanitizeVideo(raw: unknown): JukeboxVideo | null {
  if (!raw || typeof raw !== "object") return null;
  const v = raw as Partial<JukeboxVideo>;
  if (!isVideoId(v.id)) return null;
  const text = (value: unknown, max: number) => String(value ?? "").replace(/\s+/g, " ").trim().slice(0, max);
  const duration = Number(v.durationMs);
  return {
    id: v.id,
    title: text(v.title, 200) || "Sem título",
    channel: text(v.channel, 100),
    durationMs: Number.isFinite(duration) && duration > 0 && duration < MAX_DURATION_MS ? Math.round(duration) : 0,
  };
}

/** Posição atual da música (ms), limitada à duração quando conhecida. */
export function trackPosition(track: JukeboxTrack, now: number): number {
  const position = track.pausedAt ?? now - track.startedAt;
  const max = track.video.durationMs || Number.POSITIVE_INFINITY;
  return Math.max(0, Math.min(max, position));
}

/** Miniatura do vídeo (servida pelo YouTube). */
export const videoThumbnail = (id: string) => `https://i.ytimg.com/vi/${id}/mqdefault.jpg`;

/** 3:07 · 1:02:03 */
export function formatDuration(ms: number): string {
  const total = Math.max(0, Math.floor(ms / 1000));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = String(total % 60).padStart(2, "0");
  return h > 0 ? `${h}:${String(m).padStart(2, "0")}:${s}` : `${m}:${s}`;
}
