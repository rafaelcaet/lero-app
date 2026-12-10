"use client";

import { useEffect, useRef, useState } from "react";
import {
  BUBBLE_MAX_LENGTH,
  bubbleTextLength,
  EMOTES,
  limitBubbleText,
  sanitizeBubbleText,
  type Emote,
} from "@/shared/bubbles";
import type { Appearance } from "@/shared/appearance";
import type { CostumeId } from "@/shared/costumes";
import { EMOTE_SCALE, EMOTE_SIZE } from "@/game/graphics/emoteArt";
import { CloseIcon, SendIcon, SpeechIcon } from "@/components/icons";
import { PlayerAvatar } from "@/components/players/PlayerAvatar";
import { emoteImageUrl } from "./emoteImage";
import { HudButton } from "./HudButton";

/** Tamanho do emote no menu (o dobro do jogo, sem distorcer os pixels). */
const EMOTE_PX = EMOTE_SIZE * EMOTE_SCALE * 2;

/** Frases prontas: um clique e o balão sai (todas cabem no limite de 20). */
const QUICK_PHRASES = ["Oi! 👋", "Bom dia!", "Já volto", "Café? ☕", "Bora almoçar?", "Kkkkk", "Valeu!", "Tchau! 👋"];

const RECENT_KEY = "lero:bubble-recent";
const RECENT_MAX = 5;

function readRecent(): string[] {
  try {
    const parsed: unknown = JSON.parse(localStorage.getItem(RECENT_KEY) ?? "[]");
    if (!Array.isArray(parsed)) return [];
    return parsed.map(sanitizeBubbleText).filter(Boolean).slice(0, RECENT_MAX);
  } catch {
    return [];
  }
}

function saveRecent(list: string[]) {
  try {
    localStorage.setItem(RECENT_KEY, JSON.stringify(list));
  } catch {
    // sem armazenamento: vale só nesta sessão
  }
}

/** Algum campo de texto está com o foco (aí o Enter é dele, não do atalho). */
function typingSomewhere(): boolean {
  const el = document.activeElement;
  return (
    (el instanceof HTMLInputElement && el.type !== "range" && el.type !== "checkbox") ||
    el instanceof HTMLTextAreaElement ||
    (el instanceof HTMLElement && el.isContentEditable)
  );
}

/**
 * Balão de fala: mensagem curta (até 20 caracteres) ou emote, que aparece ao
 * lado da boca do personagem para todo mundo por perto. Enter abre o painel.
 */
export function BubbleMenu({
  name,
  appearance,
  costume,
  onSay,
  onEmote,
  shortcutEnabled,
}: {
  /** Jogador local, para a prévia do balão. */
  name: string;
  appearance: Appearance;
  costume: CostumeId | null;
  onSay: (text: string) => void;
  onEmote: (emote: Emote) => void;
  /** Enter abre o balão (desligado quando há janela aberta por cima do jogo). */
  shortcutEnabled: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [text, setText] = useState("");
  // O escritório só é montado no navegador, então dá para ler o localStorage aqui.
  const [recent, setRecent] = useState(readRecent);
  // Pisca o contador ao tentar passar do limite.
  const [bump, setBump] = useState(0);
  const rootRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!shortcutEnabled || open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Enter" || e.repeat || e.isComposing || typingSomewhere()) return;
      e.preventDefault();
      setOpen(true);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [shortcutEnabled, open]);

  useEffect(() => {
    if (!open) return;
    inputRef.current?.focus();
    // Clicar fora (no jogo, na barra lateral…) fecha o painel e devolve o teclado ao jogo.
    const onPointerDown = (e: PointerEvent) => {
      if (rootRef.current?.contains(e.target as Node)) return;
      setOpen(false);
      inputRef.current?.blur();
    };
    window.addEventListener("pointerdown", onPointerDown);
    return () => window.removeEventListener("pointerdown", onPointerDown);
  }, [open]);

  const close = () => {
    setOpen(false);
    // Devolve o teclado para o jogo.
    inputRef.current?.blur();
  };

  const send = (raw: string) => {
    const clean = sanitizeBubbleText(raw);
    if (!clean) return;
    onSay(clean);
    const next = [clean, ...recent.filter((r) => r !== clean)].slice(0, RECENT_MAX);
    setRecent(next);
    saveRecent(next);
    setText("");
    close();
  };

  const emote = (id: Emote) => {
    onEmote(id);
    close();
  };

  const onChange = (value: string) => {
    const limited = limitBubbleText(value);
    if (limited !== value) setBump((n) => n + 1);
    setText(limited);
  };

  // Não rouba o foco do campo ao clicar.
  const keepFocus = (e: React.MouseEvent) => e.preventDefault();
  const length = bubbleTextLength(text);
  const left = BUBBLE_MAX_LENGTH - length;
  const preview = sanitizeBubbleText(text);

  return (
    <div ref={rootRef} className="flex flex-col items-end gap-2">
      {open && (
        <div
          role="dialog"
          aria-label="Balão de fala"
          className="animate-bubble-panel w-80 max-w-[calc(100vw-2rem)] overflow-hidden rounded-2xl border border-grape-700 bg-grape-900/95 shadow-2xl backdrop-blur"
        >
          {/* Cabeçalho */}
          <div className="flex items-center justify-between gap-2 border-b border-grape-800 px-3.5 py-2.5">
            <div className="flex items-center gap-2">
              <SpeechIcon size={16} className="text-aqua-400" />
              <span className="font-display text-sm font-semibold uppercase tracking-wide text-grape-50">Balão de fala</span>
            </div>
            <button
              type="button"
              onMouseDown={keepFocus}
              onClick={close}
              aria-label="Fechar"
              title="Fechar (Esc)"
              className="-mr-1 rounded-full p-1 text-grape-400 hover:bg-grape-800 hover:text-grape-100"
            >
              <CloseIcon size={16} />
            </button>
          </div>

          {/* Prévia: como o balão aparece no jogo, ao lado do seu personagem. */}
          <div className="flex items-center gap-2 bg-grape-950/60 px-3.5 py-3">
            <PlayerAvatar name={name} appearance={appearance} costume={costume} />
            <BubblePreview text={preview} />
          </div>

          <div className="space-y-3 p-3.5">
            <form
              className="flex items-center gap-1.5 rounded-xl border border-grape-700 bg-grape-950 py-1 pl-3 pr-1 transition-colors focus-within:border-aqua-500"
              onSubmit={(e) => {
                e.preventDefault();
                send(text);
              }}
            >
              <input
                ref={inputRef}
                value={text}
                onChange={(e) => onChange(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Escape") close();
                  // Seta para cima no campo vazio repete a última frase.
                  if (e.key === "ArrowUp" && !text && recent[0]) {
                    e.preventDefault();
                    setText(recent[0]);
                  }
                }}
                placeholder="Diga algo rápido…"
                aria-label="Mensagem do balão"
                aria-describedby="bubble-counter"
                enterKeyHint="send"
                autoComplete="off"
                className="min-w-0 flex-1 bg-transparent py-1.5 text-sm text-grape-100 outline-none placeholder:text-grape-600"
              />
              <span
                key={bump}
                id="bubble-counter"
                aria-live="polite"
                className={`shrink-0 tabular-nums text-xs font-medium ${bump ? "animate-counter-shake" : ""} ${
                  left === 0 ? "text-amber-400" : left <= 5 ? "text-amber-300/80" : "text-grape-500"
                }`}
                title={`${left} caracteres restantes`}
              >
                {left}
              </span>
              <button
                type="submit"
                onMouseDown={keepFocus}
                disabled={!preview}
                aria-label="Enviar"
                className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-aqua-400 text-grape-950 transition-[background-color,opacity,transform] hover:bg-aqua-300 active:scale-95 disabled:opacity-30"
              >
                <SendIcon size={15} />
              </button>
            </form>

            {recent.length > 0 && (
              <PhraseRow title="Recentes" phrases={recent} onPick={send} keepFocus={keepFocus} />
            )}
            <PhraseRow title="Frases rápidas" phrases={QUICK_PHRASES} onPick={send} keepFocus={keepFocus} />

            <div>
              <SectionTitle>Reações</SectionTitle>
              <div className="grid grid-cols-4 gap-1.5">
                {EMOTES.map((e) => (
                  <button
                    key={e.id}
                    type="button"
                    onMouseDown={keepFocus}
                    onClick={() => emote(e.id)}
                    title={e.label}
                    className="group flex flex-col items-center gap-1 rounded-xl border border-grape-800 bg-grape-950/50 py-2 transition-[background-color,border-color,transform] hover:border-aqua-500/40 hover:bg-grape-800 active:scale-95"
                  >
                    {/* eslint-disable-next-line @next/next/no-img-element -- pixel art gerada no navegador */}
                    <img
                      src={emoteImageUrl(e.id)}
                      alt=""
                      width={EMOTE_PX}
                      height={EMOTE_PX}
                      className="transition-transform group-hover:-translate-y-0.5"
                      style={{ imageRendering: "pixelated" }}
                    />
                    <span className="text-[11px] font-medium text-grape-400 group-hover:text-grape-200">{e.label}</span>
                  </button>
                ))}
              </div>
            </div>
          </div>

          {/* Atalhos: só fazem sentido com teclado. */}
          <div className="flex items-center justify-center gap-3 border-t border-grape-800 px-3 py-2 text-[11px] text-grape-500 pointer-coarse:hidden">
            <span><Kbd>Enter</Kbd> envia</span>
            <span><Kbd>↑</Kbd> repete a última</span>
            <span><Kbd>Esc</Kbd> fecha</span>
          </div>
        </div>
      )}
      <HudButton
        onClick={() => (open ? close() : setOpen(true))}
        aria-expanded={open}
        aria-haspopup="dialog"
        title="Balão de fala (Enter)"
        active={open}
        icon={<SpeechIcon size={18} />}
        label="Falar"
        trailing={
          // Atalho só faz sentido com teclado: some em telas de toque.
          <kbd className="ml-0.5 rounded border border-grape-700 bg-grape-800 px-1.5 py-px font-sans text-[10px] font-medium text-grape-400 pointer-coarse:hidden">
            Enter
          </kbd>
        }
      />
    </div>
  );
}

/**
 * Balão no estilo do jogo (fundo claro, contorno escuro, cantos chanfrados e
 * rabinho em degraus apontando para o personagem).
 */
function BubblePreview({ text }: { text: string }) {
  return (
    <div className="relative flex min-w-0 items-center pl-2.5" aria-hidden>
      {/* Rabinho em degraus */}
      <span className="absolute left-0 top-1/2 h-1 w-3 -translate-y-[2px] bg-[#283048]" />
      <span className="absolute left-[3px] top-1/2 h-1 w-2 -translate-y-[6px] bg-[#283048]" />
      <span
        className={`relative min-w-0 truncate rounded-[3px] border-2 border-[#283048] bg-[#f8f8f8] px-2 py-0.5 font-mono text-[13px] font-bold leading-5 ${
          text ? "text-[#222222]" : "text-[#222222]/35"
        }`}
      >
        {text || "Sua mensagem…"}
      </span>
    </div>
  );
}

function PhraseRow({
  title,
  phrases,
  onPick,
  keepFocus,
}: {
  title: string;
  phrases: readonly string[];
  onPick: (text: string) => void;
  keepFocus: (e: React.MouseEvent) => void;
}) {
  return (
    <div>
      <SectionTitle>{title}</SectionTitle>
      <div className="flex flex-wrap gap-1.5">
        {phrases.map((p) => (
          <button
            key={p}
            type="button"
            onMouseDown={keepFocus}
            onClick={() => onPick(p)}
            title={`Enviar "${p}"`}
            className="max-w-full truncate rounded-full border border-grape-700 bg-grape-800/60 px-2.5 py-1 text-xs font-medium text-grape-200 transition-[background-color,border-color,color,transform] hover:border-aqua-500/50 hover:bg-aqua-950/80 hover:text-aqua-100 active:scale-95"
          >
            {p}
          </button>
        ))}
      </div>
    </div>
  );
}

function SectionTitle({ children }: { children: React.ReactNode }) {
  return <p className="mb-1.5 text-[11px] font-semibold uppercase tracking-wider text-grape-500">{children}</p>;
}

function Kbd({ children }: { children: React.ReactNode }) {
  return (
    <kbd className="rounded border border-grape-700 bg-grape-800 px-1 py-px font-sans text-[10px] font-medium text-grape-300">
      {children}
    </kbd>
  );
}
