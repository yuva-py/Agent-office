import Phaser from 'phaser';
import type { Handoff } from '../state/view';
import type { Seat } from './seats';

interface Point {
  x: number;
  y: number;
}

/** Free spots on each desk, clear of the monitor, the mug and the lamp. */
const SPOTS: Record<Seat, Point> = {
  'first-builder': { x: 189, y: 200 },
  'second-builder': { x: 189, y: 420 },
  reviewer: { x: 471, y: 200 },
  'meeting-table': { x: 432, y: 404 },
  'boss-office': { x: 688, y: 306 },
};

const STAMPS = {
  changes: { glyph: '✕', color: 0xef4444 },
  approved: { glyph: '✓', color: 0x22c55e },
  waiting: { glyph: '⋯', color: 0xf59e0b },
  outdated: { glyph: '!', color: 0x94a3b8 },
} as const;
const PLAIN = 0xfde68a;

const FLIGHT_MS = 1100;
const STAMP_MS = 260;

/** The one piece of work that goes from desk to desk, with the last decision stamped on it. */
export class WorkFolder {
  private readonly trail: Phaser.GameObjects.Graphics;
  private readonly body: Phaser.GameObjects.Container;
  private readonly scan: Phaser.GameObjects.Rectangle;
  private readonly stamp: Phaser.GameObjects.Container;
  private readonly stampArt: Phaser.GameObjects.Graphics;
  private readonly stampText: Phaser.GameObjects.Text;
  private readonly label: Phaser.GameObjects.Text;
  private target: Point | null = null;
  private mark: Handoff['mark'] = null;
  private beingRead = false;
  private readonly flight = { done: 0 };
  /** The desk that the folder is flying to. */
  private expectedAt: Seat | null = null;

  constructor(private readonly scene: Phaser.Scene) {
    this.trail = scene.add.graphics().setDepth(45);
    const page = scene.add.graphics();
    page.fillStyle(0x020617, 0.4).fillRect(-15, -16, 34, 40);
    page.fillStyle(0xd97706, 1).fillRect(-17, -21, 15, 6);
    page.fillStyle(PLAIN, 1).fillRect(-17, -18, 34, 40);
    page.lineStyle(2, 0x92400e, 1).strokeRect(-17, -18, 34, 40);
    page.fillStyle(0xfffbeb, 1).fillRect(-12, -12, 24, 29);
    page.fillStyle(0x94a3b8, 1);
    for (const [row, width] of [16, 19, 12, 17, 9].entries()) {
      page.fillRect(-9, -8 + row * 5, width, 2);
    }
    this.scan = scene.add.rectangle(0, 0, 28, 4, 0xf472b6, 0.75).setVisible(false);
    this.stampArt = scene.add.graphics();
    this.stampText = scene.add
      .text(0, 0, '', { fontFamily: 'system-ui, sans-serif', fontSize: '17px', fontStyle: 'bold', color: '#ffffff' })
      .setOrigin(0.5);
    this.stamp = scene.add.container(-15, -16, [this.stampArt, this.stampText]);
    this.label = scene.add
      .text(0, 31, '', {
        fontFamily: 'ui-monospace, SFMono-Regular, Menlo, Consolas, monospace',
        fontSize: '11px',
        fontStyle: 'bold',
        color: '#fef3c7',
        backgroundColor: '#0f172a',
        padding: { x: 4, y: 1 },
      })
      .setOrigin(0.5);
    this.body = scene.add
      .container(0, 0, [page, this.scan, this.stamp, this.label])
      .setDepth(46)
      .setVisible(false);
  }

  show(handoff: Handoff | undefined, seat: Seat | undefined, reading: boolean, still: boolean): void {
    this.scene.tweens.killTweensOf([this.flight, this.stamp]);
    this.trail.clear();
    this.expectedAt = null;
    if (!handoff || !seat) {
      this.target = null;
      this.body.setVisible(false);
      return;
    }
    const from = this.target && { x: this.body.x, y: this.body.y };
    const to = SPOTS[seat];
    this.target = to;
    this.beingRead = reading;
    this.label.setText(handoff.label);
    const stampedNow = handoff.mark !== null && handoff.mark !== this.mark;
    this.drawStamp(handoff.mark);
    this.body.setVisible(true);
    if (still || !from) {
      this.settle();
      return;
    }
    // The decision is stamped where the folder lies. Then the folder leaves with it
    if (stampedNow) {
      this.stamp.setScale(2.6).setAlpha(0);
      this.scene.tweens.add({
        targets: this.stamp, scale: 1, alpha: 1, duration: STAMP_MS, ease: 'Back.easeOut',
      });
    }
    if (Math.hypot(to.x - from.x, to.y - from.y) > 2) {
      this.expectedAt = seat;
      this.fly(from, to, stampedNow ? STAMP_MS + 200 : 0, handoff.mark);
    }
  }

  isOnItsWayTo(seat: Seat): boolean {
    return this.expectedAt === seat;
  }

  /** Puts everything at its final place. */
  settle(): void {
    this.expectedAt = null;
    this.scene.tweens.killTweensOf([this.flight, this.stamp]);
    this.trail.clear();
    this.stamp.setScale(1).setAlpha(1);
    this.scan.setVisible(false);
    if (this.target) this.body.setPosition(this.target.x, this.target.y).setScale(1);
  }

  /** A bar moves over the page while somebody reads it. */
  animate(elapsed: number): void {
    const there = this.target?.x === this.body.x && this.target.y === this.body.y;
    this.scan.setVisible(this.beingRead && there);
    this.scan.y = -10 + ((elapsed / 45) % 27);
  }

  private fly(from: Point, to: Point, delay: number, mark: Handoff['mark']): void {
    const color = mark ? STAMPS[mark].color : PLAIN;
    const middle = { x: (from.x + to.x) / 2, y: Math.min(from.y, to.y) - 70 };
    const at = (t: number): Point => ({
      x: (1 - t) ** 2 * from.x + 2 * (1 - t) * t * middle.x + t ** 2 * to.x,
      y: (1 - t) ** 2 * from.y + 2 * (1 - t) * t * middle.y + t ** 2 * to.y,
    });
    this.scene.tweens.add({
      targets: this.flight,
      done: { from: 0, to: 1 },
      delay,
      duration: FLIGHT_MS,
      ease: 'Sine.easeInOut',
      onUpdate: () => {
        const t = this.flight.done;
        const { x, y } = at(t);
        this.body.setPosition(x, y).setScale(1 + 0.3 * Math.sin(Math.PI * t));
        this.trail.clear();
        for (let dot = 0; dot < t; dot += 0.05) {
          const point = at(dot);
          this.trail.fillStyle(color, 0.25 + 0.6 * (dot / t));
          this.trail.fillRect(Math.round(point.x) - 2, Math.round(point.y) - 2, 5, 5);
        }
      },
      onComplete: () => this.settle(),
    });
  }

  private drawStamp(mark: Handoff['mark']): void {
    this.mark = mark;
    this.stamp.setVisible(mark !== null);
    if (!mark) return;
    const { glyph, color } = STAMPS[mark];
    this.stampArt.clear();
    this.stampArt.fillStyle(0x020617, 1).fillRect(-13, -13, 26, 26);
    this.stampArt.fillStyle(color, 1).fillRect(-11, -11, 22, 22);
    this.stampText.setText(glyph);
  }
}
