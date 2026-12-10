"use client";

import { useEffect, useRef, useState } from "react";
import type { Session, SessionState } from "@/session/Session";
import {
  formatDuration,
  JUKEBOX_PRICE,
  JUKEBOX_QUERY_MAX,
  JUKEBOX_REJECT_TEXT,
  JUKEBOX_SESSION_MS,
  videoThumbnail,
  type JukeboxVideo,
} from "@/shared/jukebox";
import { CloseIcon, LerocoinIcon, MusicIcon, PlayIcon, PlusIcon, SearchIcon } from "@/components/icons";
import { Backdrop, useEscape } from "@/components/players/PlayerModal";
import { useNow } from "./JukeboxBar";

const coinFormat = new Intl.NumberFormat("pt-BR");

/**
 * Janela da jukebox: busca músicas no YouTube e toca. Sem sessão ativa, a primeira
 * música paga a jukebox (1 hora); o dono pode tocar outra na hora ou pôr na fila.
 * Ao começar a tocar, a janela fecha e a barra de controle aparece.
 */
export function JukeboxModal({ session, state, onClose }: { session: Session; state: SessionState; onClose: () => void }) {
  useEscape(onClose);
  const inputRef = useRef<HTMLInputElement>(null);
  const [query, setQuery] = useState(state.jukeboxSearch?.query ?? "");
  /** Música escolhida esperando confirmar o pagamento. */
  const [confirming, setConfirming] = useState<JukeboxVideo | null>(null);
  /** Pagou e espera o servidor confirmar que a jukebox é sua. */
  const [pending, setPending] = useState(false);
  const [queued, setQueued] = useState<ReadonlySet<string>>(new Set());
  const localNow = useNow(1000);
  const now = localNow + state.serverClockOffset;

  const { jukebox, selfId, wallet, jukeboxSearch: search } = state;
  const mine = Boolean(jukebox && selfId && jukebox.ownerId === selfId);
  const busy = Boolean(jukebox && !mine);
  const coins = wallet?.coins ?? 0;
  const missing = Math.max(0, JUKEBOX_PRICE - coins);
  const rejection =
    state.jukeboxRejection && localNow - state.jukeboxRejection.at < 6000 ? JUKEBOX_REJECT_TEXT[state.jukeboxRejection.reason] : null;

  useEffect(() => inputRef.current?.focus(), []);

  // A primeira música foi aceita (a jukebox agora é sua): fecha e a barra aparece.
  useEffect(() => {
    if (pending && mine) onClose();
  }, [pending, mine, onClose]);
  // Foi recusada: libera para tentar de novo (a mensagem aparece abaixo).
  if (pending && rejection) setPending(false);

  const play = (video: JukeboxVideo, mode: "now" | "queue") => {
    session.playJukebox(video, mode);
    if (mode === "queue") setQueued((set) => new Set(set).add(video.id));
    else onClose();
  };

  const confirmPurchase = () => {
    if (!confirming) return;
    session.playJukebox(confirming, "now");
    setPending(true);
    setConfirming(null);
  };

  return (
    <Backdrop onClose={onClose}>
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="jukebox-title"
        className="relative flex max-h-full w-full max-w-lg flex-col rounded-2xl border border-grape-800 bg-grape-900 text-grape-200 shadow-2xl"
      >
        <button
          type="button"
          onClick={onClose}
          aria-label="Fechar"
          className="absolute right-3 top-3 rounded-full p-1 text-grape-500 hover:bg-grape-800 hover:text-grape-200"
        >
          <CloseIcon size={18} />
        </button>

        <header className="flex items-center gap-3 border-b border-grape-800 px-5 pb-4 pt-5 pr-12">
          <span className="rounded-xl bg-fuchsia-500/15 p-2 text-fuchsia-300">
            <MusicIcon size={22} />
          </span>
          <div className="min-w-0 flex-1">
            <h2 id="jukebox-title" className="font-display text-xl font-semibold text-grape-50">
              Jukebox
            </h2>
            <p className="text-xs text-grape-400">
              {mine ? (
                <>
                  Sua sessão · <span className="tabular-nums">{formatDuration(Math.max(0, jukebox!.expiresAt - now))}</span> restantes
                </>
              ) : (
                <>
                  {JUKEBOX_PRICE} Lerocoins por {JUKEBOX_SESSION_MS / 3_600_000} hora de música na pista
                </>
              )}
            </p>
          </div>
          {wallet && (
            <div className="flex items-center gap-1.5 rounded-full bg-grape-800 px-3 py-1">
              <LerocoinIcon size={18} />
              <span className="font-display font-semibold tabular-nums text-amber-300">{coinFormat.format(coins)}</span>
            </div>
          )}
        </header>

        {busy ? (
          <p className="m-5 rounded-xl border border-amber-400/30 bg-amber-500/10 p-3 text-sm text-amber-100">
            A jukebox está com <strong>{jukebox!.ownerName}</strong> até{" "}
            {new Date(jukebox!.expiresAt - state.serverClockOffset).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" })}. Entre
            na pista para dançar!
          </p>
        ) : (
          <>
            <form
              className="mx-4 mt-4 flex gap-2"
              onSubmit={(e) => {
                e.preventDefault();
                session.searchJukebox(query);
              }}
            >
              <div className="flex min-w-0 flex-1 items-center gap-2 rounded-xl border border-grape-700 bg-grape-950 px-3 focus-within:border-fuchsia-400">
                <SearchIcon size={16} className="shrink-0 text-grape-500" />
                <input
                  ref={inputRef}
                  value={query}
                  onChange={(e) => setQuery(e.target.value.slice(0, JUKEBOX_QUERY_MAX))}
                  placeholder="Música, artista ou link do YouTube"
                  aria-label="Buscar música no YouTube"
                  enterKeyHint="search"
                  className="h-10 min-w-0 flex-1 bg-transparent text-sm text-grape-100 outline-none placeholder:text-grape-600"
                />
              </div>
              <button
                type="submit"
                disabled={!query.trim() || search?.loading}
                className="rounded-xl bg-fuchsia-500 px-4 text-sm font-semibold text-white hover:bg-fuchsia-400 disabled:opacity-40"
              >
                Buscar
              </button>
            </form>

            {rejection && <p className="mx-4 mt-3 text-xs text-red-400">{rejection}</p>}

            <div className="mt-3 flex min-h-32 flex-col gap-2 overflow-y-auto px-4 pb-4">
              {mine && jukebox && (jukebox.current || jukebox.queue.length > 0) && (
                <QueueList
                  current={jukebox.current?.video ?? null}
                  queue={jukebox.queue}
                  onRemove={(index) => session.removeFromJukeboxQueue(index)}
                />
              )}

              {search?.loading && <p className="py-6 text-center text-sm text-grape-400">Buscando no YouTube…</p>}
              {search && !search.loading && search.error && <p className="py-4 text-center text-sm text-red-400">{search.error}</p>}
              {search && !search.loading && !search.error && search.results.length === 0 && (
                <p className="py-6 text-center text-sm text-grape-400">Nada encontrado para “{search.query}”.</p>
              )}
              {!search && (
                <p className="py-6 text-center text-sm text-grape-500">
                  Busque uma música para tocar. Quem estiver na pista ouve e dança junto.
                </p>
              )}

              {search && !search.loading && search.results.length > 0 && (
                <ul className="flex flex-col gap-1.5" aria-label="Resultados">
                  {search.results.map((video) => (
                    <li key={video.id} className="flex items-center gap-3 rounded-xl border border-grape-800 bg-grape-800/40 p-2">
                      <Thumbnail video={video} />
                      <div className="min-w-0 flex-1">
                        <p className="line-clamp-2 text-sm font-medium leading-snug text-grape-50" title={video.title}>
                          {video.title}
                        </p>
                        <p className="truncate text-xs text-grape-400">
                          {video.channel}
                          {video.durationMs > 0 && <span className="tabular-nums"> · {formatDuration(video.durationMs)}</span>}
                        </p>
                      </div>
                      <div className="flex shrink-0 flex-col gap-1">
                        {mine ? (
                          <>
                            <button
                              type="button"
                              onClick={() => play(video, "now")}
                              className="flex items-center justify-center gap-1 rounded-lg bg-fuchsia-500 px-2.5 py-1 text-xs font-semibold text-white hover:bg-fuchsia-400"
                            >
                              <PlayIcon size={11} /> Tocar
                            </button>
                            <button
                              type="button"
                              disabled={queued.has(video.id)}
                              onClick={() => play(video, "queue")}
                              className="flex items-center justify-center gap-1 rounded-lg border border-grape-700 px-2.5 py-1 text-xs font-semibold text-grape-200 hover:border-fuchsia-400/60 disabled:opacity-50"
                            >
                              {queued.has(video.id) ? (
                                "Na fila ✓"
                              ) : (
                                <>
                                  <PlusIcon size={12} /> Fila
                                </>
                              )}
                            </button>
                          </>
                        ) : (
                          <button
                            type="button"
                            disabled={pending}
                            onClick={() => setConfirming(video)}
                            className="flex items-center gap-1 rounded-lg bg-fuchsia-500 px-3 py-1.5 text-xs font-semibold text-white hover:bg-fuchsia-400 disabled:opacity-50"
                          >
                            <PlayIcon size={11} /> Tocar
                          </button>
                        )}
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </div>

            {confirming && (
              <div className="flex flex-col gap-2 border-t border-grape-800 bg-grape-950/60 p-4" role="alertdialog" aria-label="Confirmar">
                <p className="text-sm text-grape-100">
                  Tocar <strong className="text-fuchsia-200">{confirming.title}</strong> por{" "}
                  <strong className="tabular-nums text-amber-300">{JUKEBOX_PRICE}</strong> Lerocoins?
                </p>
                <p className="text-xs text-grape-400">
                  A jukebox fica com você por 1 hora: escolha mais músicas, controle o tempo e a fila. Ninguém mais pode usá-la até você
                  encerrar a sessão.
                </p>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    autoFocus
                    disabled={missing > 0}
                    onClick={confirmPurchase}
                    className="rounded-lg bg-amber-500 px-3 py-1.5 text-xs font-semibold text-grape-950 hover:bg-amber-400 disabled:cursor-not-allowed disabled:opacity-40"
                  >
                    Pagar e tocar
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirming(null)}
                    className="rounded-lg border border-grape-700 px-3 py-1.5 text-xs font-semibold text-grape-200 hover:border-grape-500"
                  >
                    Cancelar
                  </button>
                  {missing > 0 && <span className="text-xs text-grape-500">Faltam {coinFormat.format(missing)} Lerocoins</span>}
                </div>
              </div>
            )}
            {pending && <p className="border-t border-grape-800 p-3 text-center text-xs text-grape-400">Ligando a jukebox…</p>}
          </>
        )}
      </div>
    </Backdrop>
  );
}

function Thumbnail({ video }: { video: JukeboxVideo }) {
  return (
    // eslint-disable-next-line @next/next/no-img-element -- miniatura externa do YouTube
    <img src={videoThumbnail(video.id)} alt="" loading="lazy" className="aspect-video w-24 shrink-0 rounded-lg bg-grape-950 object-cover" />
  );
}

function QueueList({
  current,
  queue,
  onRemove,
}: {
  current: JukeboxVideo | null;
  queue: readonly JukeboxVideo[];
  onRemove: (index: number) => void;
}) {
  return (
    <section aria-label="Fila" className="mb-1 rounded-xl border border-fuchsia-400/20 bg-fuchsia-500/5 p-2">
      {current && (
        <p className="truncate px-1 text-xs text-grape-300">
          <span className="font-semibold text-fuchsia-300">Tocando:</span> {current.title}
        </p>
      )}
      {queue.length > 0 && (
        <ol className="mt-1 flex max-h-32 flex-col gap-0.5 overflow-y-auto">
          {queue.map((video, index) => (
            <li key={`${video.id}-${index}`} className="flex items-center gap-2 rounded px-1 py-0.5 text-xs text-grape-300 hover:bg-grape-800/60">
              <span className="w-4 text-right tabular-nums text-grape-500">{index + 1}.</span>
              <span className="min-w-0 flex-1 truncate">{video.title}</span>
              <button
                type="button"
                onClick={() => onRemove(index)}
                aria-label={`Tirar ${video.title} da fila`}
                className="rounded p-0.5 text-grape-500 hover:bg-grape-700 hover:text-grape-200"
              >
                <CloseIcon size={12} />
              </button>
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}
