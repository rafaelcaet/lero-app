import * as Phaser from "phaser";
import type { Session } from "@/session/Session";
import { DANCE_FLOOR_RECT, JUKEBOX_TILES } from "@/shared/jukebox";
import { TILE_SIZE } from "../constants";
import { MusicNotes } from "./MusicNotes";

/** Cores das luzes da pista. */
const LIGHTS = [0xff5ca8, 0xffd84a, 0x5ce0ff, 0x7ce06a, 0xc78bff] as const;
/** Lado de cada quadrado de luz (os quadrados da arte da pista). */
const CELL = TILE_SIZE / 2;
/** Uma "batida" das luzes (~128 BPM). */
const BEAT_MS = 470;

/**
 * Efeitos da jukebox no mapa: borda da pista (sempre visível, para marcar a área),
 * luzes coloridas piscando no chão, brilho no arco da jukebox e notas saindo dela
 * enquanto uma música toca.
 */
export class JukeboxEffects {
  private readonly border: Phaser.GameObjects.Graphics;
  private readonly lights: Phaser.GameObjects.Graphics;
  private readonly glow: Phaser.GameObjects.Ellipse;
  private readonly notes: MusicNotes;
  private playing = false;
  private elapsed = 0;
  private beat = 0;

  constructor(
    scene: Phaser.Scene,
    private readonly session: Session,
  ) {
    this.lights = scene.add.graphics().setDepth(1).setBlendMode(Phaser.BlendModes.ADD);
    this.border = scene.add.graphics().setDepth(2);
    this.drawBorder(0xffd84a, 0.55);

    const jx = (JUKEBOX_TILES.x + JUKEBOX_TILES.w / 2) * TILE_SIZE;
    const jy = JUKEBOX_TILES.y * TILE_SIZE + 22;
    this.glow = scene.add
      .ellipse(jx, jy, 60, 46, 0xff5ca8, 0.35)
      .setDepth(3)
      .setBlendMode(Phaser.BlendModes.ADD)
      .setVisible(false);
    this.notes = new MusicNotes(scene, { interval: 650, spread: 14, size: 10 });
  }

  update(delta: number) {
    const track = this.session.getState().jukebox?.current;
    const playing = Boolean(track && track.pausedAt === null);
    if (playing !== this.playing) {
      this.playing = playing;
      this.glow.setVisible(playing);
      this.lights.clear();
      if (!playing) this.drawBorder(0xffd84a, 0.55);
      this.elapsed = BEAT_MS;
    }
    if (!playing) return;

    const jx = (JUKEBOX_TILES.x + JUKEBOX_TILES.w / 2) * TILE_SIZE;
    this.notes.update(delta, jx, JUKEBOX_TILES.y * TILE_SIZE + 4, 900);

    this.elapsed += delta;
    // Brilho pulsando no ritmo.
    const pulse = 1 - Math.min(1, this.elapsed / BEAT_MS);
    this.glow.setAlpha(0.18 + pulse * 0.3).setScale(0.95 + pulse * 0.1);
    if (this.elapsed < BEAT_MS) return;
    this.elapsed = 0;
    this.beat++;
    const color = LIGHTS[this.beat % LIGHTS.length];
    this.glow.setFillStyle(color, 0.35);
    this.drawBorder(color, 0.9);
    this.drawLights();
  }

  private drawBorder(color: number, alpha: number) {
    const { x, y, w, h } = DANCE_FLOOR_RECT;
    this.border.clear().lineStyle(2, color, alpha).strokeRect(x + 1, y + 1, w - 2, h - 2);
  }

  /** Acende ~1/3 dos quadrados com cores aleatórias. */
  private drawLights() {
    const { x, y, w, h } = DANCE_FLOOR_RECT;
    const g = this.lights.clear();
    for (let cy = 0; cy < h / CELL; cy++) {
      for (let cx = 0; cx < w / CELL; cx++) {
        if (Math.random() > 0.35) continue;
        g.fillStyle(LIGHTS[Phaser.Math.Between(0, LIGHTS.length - 1)], 0.22 + Math.random() * 0.18);
        g.fillRect(x + cx * CELL + 1, y + cy * CELL + 1, CELL - 2, CELL - 2);
      }
    }
  }

  destroy() {
    this.notes.destroy();
    this.border.destroy();
    this.lights.destroy();
    this.glow.destroy();
  }
}
