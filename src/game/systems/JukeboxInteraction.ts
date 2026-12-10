import * as Phaser from "phaser";
import type { Session } from "@/session/Session";
import {
  DANCE_FEET_BOUNDS,
  distanceToJukebox,
  JUKEBOX_FRONT,
  JUKEBOX_INTERACT_DISTANCE,
  JUKEBOX_PRICE,
  JUKEBOX_REJECT_TEXT,
  JUKEBOX_TILES,
  onDanceFloor,
} from "@/shared/jukebox";
import { TILE_SIZE } from "../constants";
import type { Player } from "../entities/Player";
import { isTouchDevice } from "../input/touchInput";

const PROMPT_STYLE: Phaser.Types.GameObjects.Text.TextStyle = {
  fontFamily: "monospace",
  fontSize: "8px",
  color: "#ffffff",
  backgroundColor: "#2c2d41dd",
  padding: { x: 3, y: 2 },
  resolution: 4,
};

/**
 * Jukebox e pista de dança no jogo:
 * - perto da jukebox livre (ou sua), "E" abre a janela de músicas;
 * - na pista, com a jukebox ligada, "E" começa a dançar (e a ouvir); de novo, para;
 * - dançando, o personagem só anda dentro da pista.
 * O servidor confirma a dança e também prende a posição dentro da pista.
 */
export class JukeboxInteraction {
  /** O que o botão de ação (celular) faria agora; null = nada da jukebox. */
  actionLabel: string | null = null;
  private readonly prompt: Phaser.GameObjects.Text;
  private readonly keyHint = isTouchDevice() ? "" : "[E] ";
  private readonly unsubscribers: Array<() => void>;
  /** Já pediu para parar de dançar porque começou a seguir alguém. */
  private stopRequested = false;

  constructor(
    private readonly scene: Phaser.Scene,
    private readonly player: Player,
    private readonly session: Session,
  ) {
    this.prompt = scene.add.text(0, 0, "", PROMPT_STYLE).setOrigin(0.5, 1).setDepth(1000).setVisible(false);
    this.unsubscribers = [
      session.events.on("message", (msg) => {
        // Recusas de dança aparecem no jogo; as da janela de músicas, na própria janela.
        if (msg.type === "jukebox-rejected" && (msg.reason === "not-on-floor" || msg.reason === "inactive")) {
          this.flash(JUKEBOX_REJECT_TEXT[msg.reason]);
        }
      }),
    ];
  }

  /**
   * `interact` = "E" apertado neste quadro (já descontado o que é das cadeiras).
   * `blocked` = outra interação (cadeira) tem prioridade: esconde o aviso.
   */
  update(interact: boolean, blocked: boolean) {
    const state = this.session.getState();
    const player = this.player;

    // Seguir alguém tiraria o personagem da pista: para de dançar.
    if (player.dancing && state.followTargetId) {
      if (!this.stopRequested) this.session.setDancing(false);
      this.stopRequested = true;
    } else if (!player.dancing) {
      this.stopRequested = false;
    }

    if (blocked || player.seat) return this.hide();

    const online = state.selfId !== null;
    const jukebox = state.jukebox;
    const mine = online && jukebox?.ownerId === state.selfId;

    // Na frente da jukebox livre (ou sua): abre a janela de músicas.
    if (distanceToJukebox(player.x, player.y) <= JUKEBOX_INTERACT_DISTANCE && (!jukebox || mine)) {
      const label = !online ? "Conectando…" : jukebox ? `${this.keyHint}Jukebox` : `${this.keyHint}Jukebox · ${JUKEBOX_PRICE} moedas`;
      this.showPrompt(JUKEBOX_FRONT.x, JUKEBOX_TILES.y * TILE_SIZE - 2, label, !online);
      this.actionLabel = online ? "Jukebox" : null;
      if (interact && online) this.session.openJukebox();
      return;
    }

    if (player.dancing) {
      this.showPrompt(player.x, player.y - 26, `${this.keyHint}Parar de dançar`);
      this.actionLabel = "Parar de dançar";
      if (interact) this.session.setDancing(false);
      return;
    }

    if (onDanceFloor(player.x, player.y)) {
      if (!jukebox) {
        this.showPrompt(player.x, player.y - 18, "Ligue a jukebox para dançar", true);
        this.actionLabel = null;
        return;
      }
      this.showPrompt(player.x, player.y - 18, `${this.keyHint}Dançar`);
      this.actionLabel = "Dançar";
      if (interact && online) {
        player.move(0, 0);
        this.session.setDancing(true);
      }
      return;
    }

    this.hide();
  }

  /** Dançando, não deixa andar para fora da pista. */
  constrain(dx: number, dy: number): { dx: number; dy: number } {
    if (!this.player.dancing) return { dx, dy };
    const { x, y } = this.player.body.center;
    const b = DANCE_FEET_BOUNDS;
    return {
      dx: (dx < 0 && x <= b.minX) || (dx > 0 && x >= b.maxX) ? 0 : dx,
      dy: (dy < 0 && y <= b.minY) || (dy > 0 && y >= b.maxY) ? 0 : dy,
    };
  }

  /** Corrige a posição se passou da borda da pista (ex.: entrou dançando de fora). */
  clamp() {
    const player = this.player;
    if (!player.dancing || player.seat) return;
    const { x, y } = player.body.center;
    const b = DANCE_FEET_BOUNDS;
    const cx = Phaser.Math.Clamp(x, b.minX, b.maxX);
    const cy = Phaser.Math.Clamp(y, b.minY, b.maxY);
    if (cx !== x || cy !== y) player.body.reset(player.x + cx - x, player.y + cy - y);
  }

  destroy() {
    this.unsubscribers.forEach((off) => off());
    this.prompt.destroy();
  }

  private hide() {
    this.prompt.setVisible(false);
    this.actionLabel = null;
  }

  private showPrompt(x: number, y: number, text: string, muted = false) {
    this.prompt
      .setText(text)
      .setColor(muted ? "#ff9b9b" : "#ffffff")
      .setPosition(Math.round(x), Math.round(y))
      .setVisible(true);
  }

  private flash(text: string) {
    const label = this.scene.add
      .text(Math.round(this.player.x), Math.round(this.player.y - 22), text, { ...PROMPT_STYLE, color: "#ff9b9b" })
      .setOrigin(0.5, 1)
      .setDepth(1001);
    this.scene.tweens.add({
      targets: label,
      y: label.y - 10,
      alpha: 0,
      delay: 900,
      duration: 500,
      onComplete: () => label.destroy(),
    });
  }
}
