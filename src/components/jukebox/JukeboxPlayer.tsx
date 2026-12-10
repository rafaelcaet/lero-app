"use client";

import { useEffect, useRef, useState } from "react";
import { trackPosition, type JukeboxTrack } from "@/shared/jukebox";
import { PlayIcon } from "@/components/icons";

// --- YouTube IFrame Player API (só o que usamos) ---------------------------------

interface YTPlayer {
  loadVideoById(options: { videoId: string; startSeconds?: number }): void;
  playVideo(): void;
  pauseVideo(): void;
  seekTo(seconds: number, allowSeekAhead: boolean): void;
  getCurrentTime(): number;
  getPlayerState(): number;
  setVolume(volume: number): void;
  mute(): void;
  unMute(): void;
  destroy(): void;
}

interface YTEvent<T = unknown> {
  target: YTPlayer;
  data: T;
}

interface YTNamespace {
  Player: new (
    element: HTMLElement,
    options: {
      width: string;
      height: string;
      host?: string;
      playerVars: Record<string, string | number>;
      events: {
        onReady: (e: YTEvent) => void;
        onStateChange: (e: YTEvent<number>) => void;
        onError: (e: YTEvent<number>) => void;
      };
    },
  ) => YTPlayer;
}

declare global {
  interface Window {
    YT?: YTNamespace;
    onYouTubeIframeAPIReady?: () => void;
  }
}

const STATE = { ended: 0, playing: 1, paused: 2, buffering: 3 } as const;
/** Diferença tolerada entre o player e o relógio do servidor antes de corrigir. */
const MAX_DRIFT_MS = 2500;
const SYNC_INTERVAL_MS = 3000;
/** Se não começou a tocar nesse tempo, o navegador provavelmente bloqueou o som automático. */
const AUTOPLAY_TIMEOUT_MS = 3000;

let apiPromise: Promise<YTNamespace> | null = null;

/** Carrega o script do player do YouTube uma única vez. */
function loadYouTubeApi(): Promise<YTNamespace> {
  if (window.YT?.Player) return Promise.resolve(window.YT);
  apiPromise ??= new Promise((resolve, reject) => {
    const previous = window.onYouTubeIframeAPIReady;
    window.onYouTubeIframeAPIReady = () => {
      previous?.();
      if (window.YT) resolve(window.YT);
    };
    const script = document.createElement("script");
    script.src = "https://www.youtube.com/iframe_api";
    script.async = true;
    script.onerror = () => {
      apiPromise = null;
      reject(new Error("Falha ao carregar o player do YouTube"));
    };
    document.head.appendChild(script);
  });
  return apiPromise;
}

interface JukeboxPlayerProps {
  track: JukeboxTrack;
  /** Relógio do servidor − relógio local (ms). */
  serverClockOffset: number;
  /** 0–100 */
  volume: number;
  /** Sem som (o dono fora da pista: o player roda só para saber quando a música acaba). */
  muted: boolean;
  onEnded: (videoId: string) => void;
  onError: (videoId: string) => void;
  className?: string;
}

/**
 * Player do YouTube que segue o estado da jukebox: carrega a música atual na
 * posição certa (relógio do servidor), pausa/continua junto com o dono e corrige
 * o atraso de tempos em tempos. Não tem controles próprios: quem controla é o dono.
 */
export function JukeboxPlayer({ track, serverClockOffset, volume, muted, onEnded, onError, className = "" }: JukeboxPlayerProps) {
  const hostRef = useRef<HTMLDivElement>(null);
  const playerRef = useRef<YTPlayer | null>(null);
  const loadedIdRef = useRef<string | null>(null);
  const [ready, setReady] = useState(false);
  const [failed, setFailed] = useState(false);
  const [needsGesture, setNeedsGesture] = useState(false);

  // Valores mais recentes para os callbacks do player (criados uma vez só).
  const latest = useRef({ track, serverClockOffset, volume, muted, onEnded, onError });
  useEffect(() => {
    latest.current = { track, serverClockOffset, volume, muted, onEnded, onError };
  });

  const expectedSeconds = () => {
    const { track, serverClockOffset } = latest.current;
    return trackPosition(track, Date.now() + serverClockOffset) / 1000;
  };

  // Cria o player uma vez.
  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    let cancelled = false;
    let player: YTPlayer | null = null;
    const element = document.createElement("div");
    host.appendChild(element);

    loadYouTubeApi()
      .then((YT) => {
        if (cancelled) return;
        player = new YT.Player(element, {
          width: "100%",
          height: "100%",
          host: "https://www.youtube-nocookie.com",
          playerVars: { autoplay: 1, controls: 0, disablekb: 1, fs: 0, iv_load_policy: 3, modestbranding: 1, playsinline: 1, rel: 0 },
          events: {
            onReady: (e) => {
              if (cancelled) return;
              playerRef.current = e.target;
              setReady(true);
            },
            onStateChange: (e) => {
              const { track, onEnded } = latest.current;
              if (e.data === STATE.playing) setNeedsGesture(false);
              if (e.data === STATE.ended && loadedIdRef.current === track.video.id) onEnded(track.video.id);
              // O dono pausou: não deixa o player continuar sozinho.
              if (e.data === STATE.playing && track.pausedAt !== null) e.target.pauseVideo();
            },
            onError: () => {
              const { track, onError } = latest.current;
              if (loadedIdRef.current === track.video.id) onError(track.video.id);
            },
          },
        });
      })
      .catch(() => !cancelled && setFailed(true));

    return () => {
      cancelled = true;
      playerRef.current = null;
      loadedIdRef.current = null;
      player?.destroy();
      element.remove();
    };
  }, []);

  // Troca de música, salto no tempo, pausa e retomada.
  const videoId = track.video.id;
  const paused = track.pausedAt !== null;
  useEffect(() => {
    const player = playerRef.current;
    if (!ready || !player) return;
    const start = expectedSeconds();
    if (loadedIdRef.current !== videoId) {
      loadedIdRef.current = videoId;
      player.loadVideoById({ videoId, startSeconds: start });
      if (paused) player.pauseVideo();
    } else {
      player.seekTo(start, true);
      if (paused) player.pauseVideo();
      else player.playVideo();
    }
    if (paused) return;
    // Som bloqueado pelo navegador (sem interação): mostra o botão para ouvir.
    const timer = setTimeout(() => {
      const state = playerRef.current?.getPlayerState();
      if (state !== STATE.playing && state !== STATE.buffering && state !== STATE.ended) setNeedsGesture(true);
    }, AUTOPLAY_TIMEOUT_MS);
    return () => clearTimeout(timer);
  }, [ready, videoId, paused, track.startedAt, track.pausedAt]);

  // Corrige o atraso (ex.: travou para carregar).
  useEffect(() => {
    if (!ready || paused) return;
    const timer = setInterval(() => {
      const player = playerRef.current;
      if (!player || player.getPlayerState() !== STATE.playing) return;
      const drift = Math.abs(player.getCurrentTime() - expectedSeconds()) * 1000;
      if (drift > MAX_DRIFT_MS) player.seekTo(expectedSeconds(), true);
    }, SYNC_INTERVAL_MS);
    return () => clearInterval(timer);
  }, [ready, paused]);

  useEffect(() => {
    const player = playerRef.current;
    if (!ready || !player) return;
    player.setVolume(volume);
    if (muted || volume === 0) player.mute();
    else player.unMute();
  }, [ready, volume, muted]);

  const resume = () => {
    const player = playerRef.current;
    if (!player) return;
    player.seekTo(expectedSeconds(), true);
    player.playVideo();
    setNeedsGesture(false);
  };

  return (
    <div className={`relative aspect-video overflow-hidden rounded-lg bg-black ${className}`}>
      {/* O iframe do YouTube entra aqui (criado fora do React). Sem cliques: quem controla é o dono. */}
      <div ref={hostRef} className="pointer-events-none absolute inset-0 [&_iframe]:h-full [&_iframe]:w-full" aria-hidden />
      {failed && (
        <p className="absolute inset-0 flex items-center justify-center p-1 text-center text-[10px] text-grape-300">
          Player do YouTube indisponível
        </p>
      )}
      {needsGesture && !muted && (
        <button
          type="button"
          onClick={resume}
          className="absolute inset-0 flex items-center justify-center gap-1 bg-black/60 text-xs font-semibold text-white"
        >
          <PlayIcon size={14} /> Ouvir
        </button>
      )}
    </div>
  );
}
