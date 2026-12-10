import * as Phaser from "phaser";

const NOTES = ["♪", "♫", "♪", "♬"] as const;
const COLORS = ["#ff5ca8", "#ffd84a", "#5ce0ff", "#7ce06a", "#c78bff"] as const;

export interface MusicNotesOptions {
  /** Intervalo entre notas (ms). */
  interval: number;
  /** Quanto as notas se espalham na horizontal ao nascer (px). */
  spread: number;
  /** Tamanho da fonte (px). */
  size?: number;
}

/**
 * Notas musicais coloridas que sobem e somem: acima de quem dança e saindo da
 * jukebox. Cada nota fica no mundo com tween próprio e se destrói sozinha.
 */
export class MusicNotes {
  private readonly notes = new Set<Phaser.GameObjects.Text>();
  private elapsed: number;
  private count = 0;

  constructor(
    private readonly scene: Phaser.Scene,
    private readonly options: MusicNotesOptions,
  ) {
    // Começa com um intervalo aleatório para dançarinos vizinhos não soltarem notas juntos.
    this.elapsed = Math.random() * options.interval;
  }

  /** (x, y) = de onde a nota sai. */
  update(delta: number, x: number, y: number, depth: number) {
    this.elapsed += delta;
    if (this.elapsed < this.options.interval) return;
    this.elapsed = 0;
    this.spawn(x, y, depth);
  }

  private spawn(x: number, y: number, depth: number) {
    const { spread, size = 9 } = this.options;
    const i = this.count++;
    const note = this.scene.add
      .text(Math.round(x + Phaser.Math.Between(-spread, spread)), Math.round(y), NOTES[i % NOTES.length], {
        fontFamily: "monospace",
        fontSize: `${size}px`,
        fontStyle: "bold",
        color: COLORS[Phaser.Math.Between(0, COLORS.length - 1)],
        stroke: "#1a1626",
        strokeThickness: 2,
        resolution: 4,
      })
      .setOrigin(0.5)
      .setDepth(depth);
    this.notes.add(note);
    const drift = (i % 2 === 0 ? 1 : -1) * Phaser.Math.Between(4, 9);
    this.scene.tweens.add({
      targets: note,
      x: note.x + drift,
      y: note.y - Phaser.Math.Between(16, 24),
      alpha: { from: 1, to: 0 },
      angle: drift * 2,
      duration: 1600,
      ease: "Sine.easeOut",
      onComplete: () => {
        this.notes.delete(note);
        note.destroy();
      },
    });
  }

  destroy() {
    for (const note of this.notes) {
      this.scene?.tweens.killTweensOf(note);
      note.destroy();
    }
    this.notes.clear();
  }
}
