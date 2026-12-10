"use client";

import { useCallback, useEffect, useState } from "react";
import type { Session, SessionState } from "@/session/Session";
import { formatDuration, trackPosition } from "@/shared/jukebox";
import { MusicIcon, PauseIcon, PlayIcon, PlusIcon, SkipIcon, VolumeIcon, VolumeOffIcon } from "@/components/icons";
import { JukeboxPlayer } from "./JukeboxPlayer";

const VOLUME_KEY = "lero:jukebox-volume";
const DEFAULT_VOLUME = 60;

function readVolume(): number {
  try {
    const saved = Number(localStorage.getItem(VOLUME_KEY));
    return localStorage.getItem(VOLUME_KEY) !== null && Number.isFinite(saved) ? Math.min(100, Math.max(0, saved)) : DEFAULT_VOLUME;
  } catch {
    return DEFAULT_VOLUME;
  }
}

/** Relógio local que avança a cada meio segundo (para o tempo da música). */
export function useNow(intervalMs = 500): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), intervalMs);
    return () => clearInterval(timer);
  }, [intervalMs]);
  return now;
}

/**
 * Barra da jukebox. O dono vê os controles (tempo, pausa, pular, fila, encerrar)
 * enquanto a sessão dura; quem está dançando vê a música, o volume e o botão de
 * parar. O player do YouTube fica aqui: só toca com som para quem está na pista.
 */
export function JukeboxBar({
  session,
  state,
  onOpenSearch,
  className = "",
}: {
  session: Session;
  state: SessionState;
  onOpenSearch: () => void;
  className?: string;
}) {
  const jukebox = state.jukebox;
  const selfId = state.selfId;
  const mine = Boolean(jukebox && selfId && jukebox.ownerId === selfId);
  const dancing = Boolean(selfId && state.players[selfId]?.dancing);
  const [volume, setVolume] = useState(readVolume);
  // Posição sendo arrastada no controle de tempo (só envia ao soltar).
  const [dragging, setDragging] = useState<number | null>(null);
  const [confirmEnd, setConfirmEnd] = useState(false);
  const now = useNow() + state.serverClockOffset;

  const changeVolume = (value: number) => {
    setVolume(value);
    try {
      localStorage.setItem(VOLUME_KEY, String(value));
    } catch {
      // sem armazenamento: vale só nesta sessão
    }
  };

  const onEnded = useCallback((videoId: string) => session.reportJukebox(videoId, "ended"), [session]);
  const onError = useCallback((videoId: string) => session.reportJukebox(videoId, "error"), [session]);

  if (!jukebox || (!mine && !dancing)) return null;

  const track = jukebox.current;
  const duration = track?.video.durationMs ?? 0;
  const position = track ? trackPosition(track, now) : 0;
  const paused = track ? track.pausedAt !== null : false;
  const remaining = Math.max(0, jukebox.expiresAt - now);

  const commitSeek = () => {
    if (dragging === null) return;
    session.seekJukebox(dragging);
    setDragging(null);
  };

  // Não rouba o foco do jogo ao clicar.
  const keepFocus = (e: React.MouseEvent) => e.preventDefault();
  const iconButton =
    "flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-grape-100 hover:bg-grape-700 disabled:opacity-40 disabled:hover:bg-transparent";

  return (
    <section
      aria-label="Jukebox"
      className={`w-80 max-w-[calc(100vw-1.5rem)] rounded-2xl border border-fuchsia-400/30 bg-grape-900/95 p-2.5 text-grape-200 shadow-xl ${className}`}
    >
      <div className="flex gap-2.5">
        {track ? (
          <JukeboxPlayer
            track={track}
            serverClockOffset={state.serverClockOffset}
            volume={volume}
            muted={!dancing}
            onEnded={onEnded}
            onError={onError}
            className="w-28 shrink-0"
          />
        ) : (
          <div className="flex aspect-video w-28 shrink-0 items-center justify-center rounded-lg bg-grape-950 text-fuchsia-300">
            <MusicIcon size={22} />
          </div>
        )}
        <div className="flex min-w-0 flex-1 flex-col justify-center">
          <p className="truncate text-sm font-semibold text-grape-50" title={track?.video.title}>
            {track ? track.video.title : "Nada tocando"}
          </p>
          <p className="truncate text-xs text-grape-400">
            {track ? track.video.channel : mine ? "Escolha uma música" : "Aguardando a próxima música"}
          </p>
          <p className="mt-0.5 truncate text-[11px] text-fuchsia-300">
            {mine ? (
              <>
                Sua jukebox · <span className="tabular-nums">{formatDuration(remaining)}</span> restantes
              </>
            ) : (
              <>Jukebox de {jukebox.ownerName}</>
            )}
          </p>
        </div>
      </div>

      {track && (
        <div className="mt-2 flex items-center gap-2 text-[11px] tabular-nums text-grape-400">
          <span className="w-9 text-right">{formatDuration(dragging ?? position)}</span>
          {mine && duration > 0 ? (
            <input
              type="range"
              min={0}
              max={duration}
              step={1000}
              value={dragging ?? position}
              onChange={(e) => setDragging(Number(e.target.value))}
              onPointerUp={commitSeek}
              onKeyUp={commitSeek}
              onBlur={commitSeek}
              aria-label="Tempo da música"
              className="h-1.5 min-w-0 flex-1 cursor-pointer accent-fuchsia-400"
            />
          ) : (
            <div className="h-1.5 min-w-0 flex-1 overflow-hidden rounded-full bg-grape-700">
              <div
                className="h-full rounded-full bg-fuchsia-400"
                style={{ width: duration > 0 ? `${Math.min(100, (position / duration) * 100)}%` : "100%" }}
              />
            </div>
          )}
          <span className="w-9">{duration > 0 ? formatDuration(duration) : "--:--"}</span>
        </div>
      )}

      <div className="mt-2 flex items-center gap-1">
        {mine && (
          <>
            <button
              type="button"
              onMouseDown={keepFocus}
              disabled={!track}
              onClick={() => session.jukeboxControl(paused ? "resume" : "pause")}
              className={iconButton}
              aria-label={paused ? "Continuar" : "Pausar"}
              title={paused ? "Continuar" : "Pausar"}
            >
              {paused ? <PlayIcon size={15} /> : <PauseIcon size={15} />}
            </button>
            <button
              type="button"
              onMouseDown={keepFocus}
              disabled={!track}
              onClick={() => session.jukeboxControl("skip")}
              className={iconButton}
              aria-label="Próxima música"
              title={jukebox.queue.length ? `Próxima: ${jukebox.queue[0].title}` : "Pular (a fila está vazia)"}
            >
              <SkipIcon size={15} />
            </button>
          </>
        )}
        <button
          type="button"
          onMouseDown={keepFocus}
          onClick={() => changeVolume(volume === 0 ? DEFAULT_VOLUME : 0)}
          className={iconButton}
          aria-label={volume === 0 ? "Ligar o som" : "Tirar o som"}
          title={dancing ? "Volume (só para você)" : "Você só ouve dançando na pista"}
        >
          {volume === 0 ? <VolumeOffIcon size={16} /> : <VolumeIcon size={16} />}
        </button>
        <input
          type="range"
          min={0}
          max={100}
          value={volume}
          onChange={(e) => changeVolume(Number(e.target.value))}
          aria-label="Volume da jukebox"
          className="h-1.5 w-20 min-w-0 cursor-pointer accent-fuchsia-400"
        />
        <div className="flex-1" />
        {mine && (
          <button
            type="button"
            onMouseDown={keepFocus}
            onClick={onOpenSearch}
            className="flex h-8 items-center gap-1 rounded-full bg-fuchsia-500/20 px-3 text-xs font-semibold text-fuchsia-100 hover:bg-fuchsia-500/30"
          >
            <PlusIcon size={14} /> Música
            {jukebox.queue.length > 0 && (
              <span className="rounded-full bg-fuchsia-400/30 px-1.5 text-[10px] tabular-nums">{jukebox.queue.length}</span>
            )}
          </button>
        )}
      </div>

      <div className="mt-2 flex items-center justify-end gap-2 border-t border-grape-800 pt-2 text-xs">
        {!mine && <span className="mr-auto text-grape-400">{dancing ? "Você está na pista 🕺" : ""}</span>}
        {mine && !dancing && <span className="mr-auto text-grape-500">Entre na pista para ouvir</span>}
        {dancing && (
          <button
            type="button"
            onMouseDown={keepFocus}
            onClick={() => session.setDancing(false)}
            className="rounded-full border border-grape-700 px-3 py-1 font-medium text-grape-200 hover:border-grape-500"
          >
            Parar de dançar
          </button>
        )}
        {mine &&
          (confirmEnd ? (
            <>
              <span className="text-amber-200">Encerrar?</span>
              <button
                type="button"
                onMouseDown={keepFocus}
                onClick={() => session.jukeboxControl("end")}
                className="rounded-full bg-red-500/80 px-3 py-1 font-semibold text-white hover:bg-red-500"
              >
                Sim
              </button>
              <button
                type="button"
                onMouseDown={keepFocus}
                onClick={() => setConfirmEnd(false)}
                className="rounded-full border border-grape-700 px-3 py-1 font-medium text-grape-200 hover:border-grape-500"
              >
                Não
              </button>
            </>
          ) : (
            <button
              type="button"
              onMouseDown={keepFocus}
              onClick={() => setConfirmEnd(true)}
              title="Libera a jukebox para outra pessoa (o tempo restante não é devolvido)"
              className="rounded-full border border-red-400/40 px-3 py-1 font-medium text-red-200 hover:bg-red-500/15"
            >
              Encerrar sessão
            </button>
          ))}
      </div>
    </section>
  );
}
