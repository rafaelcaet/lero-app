/**
 * Busca de músicas no YouTube para a jukebox. Roda no servidor do jogo (o navegador
 * não consegue buscar direto por causa do CORS e para não expor a chave da API).
 *
 * - Com YOUTUBE_API_KEY: usa a YouTube Data API v3 (search + videos para a duração).
 * - Sem chave: lê a página de resultados do YouTube (sem garantia de estabilidade,
 *   mas funciona sem configurar nada).
 * - Um link do YouTube (ou o id do vídeo) na busca devolve aquele vídeo.
 */
import { JUKEBOX_QUERY_MAX, parseYoutubeId, sanitizeVideo, type JukeboxVideo } from "../src/shared/jukebox.ts";

const MAX_RESULTS = 12;
const TIMEOUT_MS = 8000;
const CACHE_TTL_MS = 10 * 60 * 1000;
const CACHE_MAX = 200;

/** Erro com mensagem que pode ser mostrada ao jogador. */
export class SearchError extends Error {}

const cache = new Map<string, { at: number; results: JukeboxVideo[] }>();

export async function searchYoutube(rawQuery: string): Promise<JukeboxVideo[]> {
  const query = rawQuery.replace(/\s+/g, " ").trim().slice(0, JUKEBOX_QUERY_MAX);
  if (!query) return [];
  const key = query.toLowerCase();
  const cached = cache.get(key);
  if (cached && Date.now() - cached.at < CACHE_TTL_MS) return cached.results;

  const apiKey = process.env.YOUTUBE_API_KEY?.trim();
  const id = parseYoutubeId(query);
  let results: JukeboxVideo[];
  if (id) results = apiKey ? await videosById(apiKey, [id]) : await videoByIdWithoutKey(id);
  else results = apiKey ? await searchWithApi(apiKey, query) : await searchWithoutKey(query);

  if (cache.size >= CACHE_MAX) cache.delete(cache.keys().next().value!);
  cache.set(key, { at: Date.now(), results });
  return results;
}

async function fetchText(url: string, init?: RequestInit): Promise<{ status: number; text: string }> {
  try {
    const res = await fetch(url, { ...init, signal: AbortSignal.timeout(TIMEOUT_MS) });
    return { status: res.status, text: await res.text() };
  } catch (err) {
    console.warn("[youtube] falha na requisição:", (err as Error).message);
    throw new SearchError("Não foi possível falar com o YouTube. Tente de novo.");
  }
}

// --- YouTube Data API v3 -------------------------------------------------------

/** "PT1H2M3S" → ms */
function parseIsoDuration(iso: string | undefined): number {
  const m = iso?.match(/^P(?:(\d+)D)?T?(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?$/);
  if (!m) return 0;
  const [, d, h, min, s] = m.map((v) => Number(v ?? 0));
  return (((d * 24 + h) * 60 + min) * 60 + s) * 1000;
}

async function callApi(path: string, params: Record<string, string>): Promise<Record<string, unknown>> {
  const url = `https://www.googleapis.com/youtube/v3/${path}?${new URLSearchParams(params)}`;
  const { status, text } = await fetchText(url);
  if (status !== 200) {
    console.warn(`[youtube] API respondeu ${status}: ${text.slice(0, 300)}`);
    throw new SearchError(status === 403 ? "A cota de buscas do YouTube acabou por hoje." : "A busca no YouTube falhou.");
  }
  return JSON.parse(text);
}

interface ApiVideo {
  id: string;
  snippet?: { title?: string; channelTitle?: string; liveBroadcastContent?: string };
  contentDetails?: { duration?: string };
  status?: { embeddable?: boolean };
}

async function videosById(apiKey: string, ids: string[]): Promise<JukeboxVideo[]> {
  if (ids.length === 0) return [];
  const data = await callApi("videos", { part: "snippet,contentDetails,status", id: ids.join(","), key: apiKey });
  const items = (data.items as ApiVideo[] | undefined) ?? [];
  const byId = new Map(items.map((v) => [v.id, v]));
  return ids.flatMap((id) => {
    const v = byId.get(id);
    if (!v || v.status?.embeddable === false) return [];
    const video = sanitizeVideo({
      id,
      title: decodeEntities(v.snippet?.title ?? ""),
      channel: decodeEntities(v.snippet?.channelTitle ?? ""),
      durationMs: v.snippet?.liveBroadcastContent === "live" ? 0 : parseIsoDuration(v.contentDetails?.duration),
    });
    return video ? [video] : [];
  });
}

async function searchWithApi(apiKey: string, query: string): Promise<JukeboxVideo[]> {
  const data = await callApi("search", {
    part: "id",
    type: "video",
    videoEmbeddable: "true",
    maxResults: String(MAX_RESULTS),
    q: query,
    key: apiKey,
  });
  const ids = ((data.items as Array<{ id?: { videoId?: string } }> | undefined) ?? []).flatMap((i) =>
    i.id?.videoId ? [i.id.videoId] : [],
  );
  return videosById(apiKey, ids);
}

function decodeEntities(text: string): string {
  return text
    .replace(/&amp;/g, "&")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">");
}

// --- sem chave: página de resultados -------------------------------------------

const HEADERS = {
  "accept-language": "pt-BR,pt;q=0.9,en;q=0.8",
  "user-agent": "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36",
  // Pula a tela de consentimento de cookies (Europa).
  cookie: "CONSENT=YES+1; SOCS=CAI",
};

/** "3:07" / "1:02:03" → ms */
function parseClock(text: string | undefined): number {
  if (!text || !/^\d+(:\d+){1,2}$/.test(text)) return 0;
  return text.split(":").reduce((acc, part) => acc * 60 + Number(part), 0) * 1000;
}

type Json = Record<string, unknown>;

const runsText = (node: unknown): string => {
  const n = node as { runs?: Array<{ text?: string }>; simpleText?: string } | undefined;
  return n?.simpleText ?? n?.runs?.map((r) => r.text ?? "").join("") ?? "";
};

/** Percorre o JSON da página juntando os `videoRenderer` (resultados de vídeo). */
function collectVideoRenderers(root: unknown, out: Json[] = [], depth = 0): Json[] {
  if (!root || typeof root !== "object" || depth > 40 || out.length >= MAX_RESULTS * 2) return out;
  if (Array.isArray(root)) {
    for (const item of root) collectVideoRenderers(item, out, depth + 1);
    return out;
  }
  for (const [key, value] of Object.entries(root as Json)) {
    if (key === "videoRenderer" && value && typeof value === "object") out.push(value as Json);
    else collectVideoRenderers(value, out, depth + 1);
  }
  return out;
}

async function searchWithoutKey(query: string): Promise<JukeboxVideo[]> {
  // sp=EgIQAQ== filtra só vídeos (sem canais e playlists).
  const url = `https://www.youtube.com/results?${new URLSearchParams({ search_query: query, sp: "EgIQAQ==" })}`;
  const { status, text } = await fetchText(url, { headers: HEADERS });
  const json = text.match(/var ytInitialData\s*=\s*(\{[\s\S]+?\});\s*<\/script>/)?.[1];
  if (status !== 200 || !json) {
    console.warn(`[youtube] página de busca inesperada (status ${status}).`);
    throw new SearchError("A busca no YouTube falhou. Tente colar o link do vídeo.");
  }
  let data: unknown;
  try {
    data = JSON.parse(json);
  } catch {
    throw new SearchError("A busca no YouTube falhou. Tente colar o link do vídeo.");
  }
  const seen = new Set<string>();
  const results: JukeboxVideo[] = [];
  for (const r of collectVideoRenderers(data)) {
    const video = sanitizeVideo({
      id: r.videoId,
      title: runsText(r.title),
      channel: runsText(r.ownerText ?? r.longBylineText),
      durationMs: parseClock(runsText(r.lengthText)),
    });
    if (!video || seen.has(video.id)) continue;
    seen.add(video.id);
    results.push(video);
    if (results.length >= MAX_RESULTS) break;
  }
  return results;
}

/** Link colado sem chave: procura pelo id (para ter a duração) ou, se não achar, usa o oEmbed. */
async function videoByIdWithoutKey(id: string): Promise<JukeboxVideo[]> {
  const found = await searchWithoutKey(id).catch(() => []);
  const match = found.find((v) => v.id === id);
  if (match) return [match];

  const url = `https://www.youtube.com/oembed?${new URLSearchParams({ url: `https://www.youtube.com/watch?v=${id}`, format: "json" })}`;
  const { status, text } = await fetchText(url, { headers: HEADERS });
  if (status !== 200) throw new SearchError("Vídeo não encontrado ou não pode ser tocado fora do YouTube.");
  const data = JSON.parse(text) as { title?: string; author_name?: string };
  const video = sanitizeVideo({ id, title: data.title, channel: data.author_name, durationMs: 0 });
  return video ? [video] : [];
}
