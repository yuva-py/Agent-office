import type Phaser from 'phaser';

const PANE = 76;
const CLOUD = 18;
const WINDOWS = [62, 208, 378, 690];
const MUGS = [
  { x: 92, y: 204 }, { x: 374, y: 204 }, { x: 799, y: 302 },
];

/** Small things that move in any office. They say nothing about the work. */
export class Ambience {
  private readonly art: Phaser.GameObjects.Graphics;

  constructor(scene: Phaser.Scene) {
    this.art = scene.add.graphics().setDepth(33);
    this.draw(0, true);
  }

  draw(elapsed: number, still = false): void {
    const g = this.art;
    g.clear();
    // Clouds cross each window and stay inside its frame
    g.fillStyle(0xe0f2fe, 0.4);
    for (const [i, x] of WINDOWS.entries()) {
      const at = ((elapsed / 420 + 29 * i + 14) % (PANE + CLOUD)) - CLOUD;
      const left = Math.max(0, at);
      g.fillRect(x + left, 16 + (i % 2) * 5, Math.min(PANE, at + CLOUD) - left, 5);
    }
    if (still) return;
    for (const [i, { x, y }] of MUGS.entries()) {
      for (const puff of [0, 0.5]) {
        const t = (elapsed / 2600 + i * 0.37 + puff) % 1;
        g.fillStyle(0xe2e8f0, 0.4 * (1 - t));
        g.fillRect(Math.round(x + 2 * Math.sin(t * 7 + i)), Math.round(y - 14 * t), 3, 3);
      }
    }
  }
}
