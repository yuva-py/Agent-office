import Phaser from 'phaser';
import type { DeskId } from '../state/types';
import type { DeskView, LampColor, OfficeView } from '../state/view';
import { Ambience } from './ambience';
import { WorkFolder } from './folder';
import { seatDesks } from './seats';
import type { Seat } from './seats';

interface StationConfig {
  seat: Seat;
  /** Center of the clickable furniture/zone */
  x: number;
  y: number;
  hitWidth: number;
  hitHeight: number;
  /** Top and bottom of the selection frame, where the clickable area holds other things. */
  frame?: [top: number, bottom: number];
  /** Where the short status bubble floats */
  bubbleX: number;
  bubbleY: number;
  /** Where the nameplate sits */
  nameX: number;
  nameY: number;
  /** Where the desk test lamp sits (null for Boss's office) */
  lampX: number | null;
  lampY: number | null;
  accent: number;
}

interface CharacterStyle {
  seat: Seat;
  shirt: number;
  shirtShade: number;
  hair: number;
  skin: number;
  pants: number;
  hasGlasses?: boolean;
  hasHeadset?: boolean;
  hasBlazer?: boolean;
  homeX: number;
  homeY: number;
  meetingX: number;
  meetingY: number;
}

interface CharacterSprite {
  style: CharacterStyle;
  container: Phaser.GameObjects.Container;
  bodyG: Phaser.GameObjects.Graphics;
  leftArm: Phaser.GameObjects.Rectangle;
  rightArm: Phaser.GameObjects.Rectangle;
  leftFoot: Phaser.GameObjects.Rectangle;
  rightFoot: Phaser.GameObjects.Rectangle;
  eyelids: Phaser.GameObjects.Graphics;
  clipboard: Phaser.GameObjects.Rectangle | null;
  targetX: number;
  targetY: number;
  isTyping: boolean;
  typingBurstMs: number;
}

interface StationVisual {
  config: StationConfig;
  selectionFrame: Phaser.GameObjects.Graphics;
  bubbleBg: Phaser.GameObjects.Graphics;
  bubbleText: Phaser.GameObjects.Text;
  lampGraphics: Phaser.GameObjects.Graphics | null;
  lampText: Phaser.GameObjects.Text | null;
  screenGlow: Phaser.GameObjects.Rectangle | null;
  /** Lines of text that scroll while the person types. */
  screenLines: Phaser.GameObjects.Graphics | null;
  quietText: Phaser.GameObjects.Text;
  nameText: Phaser.GameObjects.Text;
  bossBoardText: Phaser.GameObjects.Text | null;
  meetingFolders: Phaser.GameObjects.Graphics | null;
}

const LAMP_STYLES: Record<
  LampColor,
  { fill: number; stroke: number; symbol: string; short: string; textHex: string }
> = {
  green: {
    fill: 0x22c55e,
    stroke: 0x14532d,
    symbol: '✓',
    short: 'PASS',
    textHex: '#86efac',
  },
  amber: {
    fill: 0xf59e0b,
    stroke: 0x78350f,
    symbol: '!',
    short: 'PEND',
    textHex: '#fde68a',
  },
  red: {
    fill: 0xef4444,
    stroke: 0x7f1d1d,
    symbol: '✕',
    short: 'FAIL',
    textHex: '#fca5a5',
  },
  grey: {
    fill: 0x94a3b8,
    stroke: 0x334155,
    symbol: '?',
    short: 'UNKN',
    textHex: '#cbd5e1',
  },
};

const STATIONS: StationConfig[] = [
  {
    seat: 'first-builder',
    x: 150,
    y: 192,
    hitWidth: 210,
    hitHeight: 162,
    bubbleX: 150,
    bubbleY: 88,
    nameX: 150,
    nameY: 256,
    lampX: 222,
    lampY: 194,
    accent: 0x38bdf8,
  },
  {
    seat: 'second-builder',
    x: 150,
    y: 412,
    hitWidth: 210,
    hitHeight: 162,
    bubbleX: 150,
    bubbleY: 308,
    nameX: 150,
    nameY: 476,
    lampX: 222,
    lampY: 414,
    accent: 0xa78bfa,
  },
  {
    seat: 'reviewer',
    x: 432,
    y: 192,
    hitWidth: 210,
    hitHeight: 162,
    bubbleX: 432,
    bubbleY: 88,
    nameX: 432,
    nameY: 256,
    lampX: 504,
    lampY: 194,
    accent: 0xf472b6,
  },
  {
    seat: 'meeting-table',
    x: 432,
    y: 412,
    hitWidth: 228,
    hitHeight: 162,
    bubbleX: 432,
    bubbleY: 298,
    nameX: 432,
    nameY: 482,
    lampX: 524,
    lampY: 406,
    accent: 0x34d399,
  },
  {
    seat: 'boss-office',
    x: 742,
    y: 292,
    hitWidth: 226,
    hitHeight: 372,
    frame: [142, 468],
    bubbleX: 742,
    bubbleY: 176,
    nameX: 742,
    nameY: 388,
    lampX: null, // Boss's office never shows a test lamp
    lampY: null,
    accent: 0xfbbf24,
  },
];

const CHARACTERS: CharacterStyle[] = [
  {
    seat: 'first-builder',
    shirt: 0x2563eb,
    shirtShade: 0x1d4ed8,
    hair: 0x1e293b,
    skin: 0xfdba74,
    pants: 0x1e293b,
    hasHeadset: true,
    homeX: 150,
    homeY: 162,
    meetingX: 356,
    meetingY: 388,
  },
  {
    seat: 'second-builder',
    shirt: 0x7c3aed,
    shirtShade: 0x6d28d9,
    hair: 0x451a03,
    skin: 0xfed7aa,
    pants: 0x312e81,
    hasGlasses: true,
    homeX: 150,
    homeY: 382,
    meetingX: 356,
    meetingY: 422,
  },
  {
    seat: 'reviewer',
    shirt: 0xdb2777,
    shirtShade: 0xbe185d,
    hair: 0x312e81,
    skin: 0xfde68a,
    pants: 0x334155,
    hasGlasses: true,
    homeX: 432,
    homeY: 162,
    meetingX: 432,
    meetingY: 364,
  },
  {
    seat: 'boss-office',
    shirt: 0x0f766e,
    shirtShade: 0x115e59,
    hair: 0x0f172a,
    skin: 0xfdba74,
    pants: 0x0f172a,
    hasBlazer: true,
    homeX: 742,
    homeY: 266,
    meetingX: 742,
    meetingY: 266,
  },
];

export interface OfficeSceneConfig {
  initialView: OfficeView;
  initialSelectedDesk: DeskId;
  reducedMotion: boolean;
  /** Without it the room is a picture and nothing in it can be clicked. */
  onSelectDesk?: (deskId: DeskId) => void;
}

export class OfficeScene extends Phaser.Scene {
  private currentView: OfficeView;
  private seated: ReturnType<typeof seatDesks>;
  private selectedDeskId: DeskId;
  private reducedMotion: boolean;
  private onSelectDesk: OfficeSceneConfig['onSelectDesk'];
  private folder!: WorkFolder;
  private ambience!: Ambience;
  private stations = new Map<Seat, StationVisual>();
  private characters = new Map<Seat, CharacterSprite>();
  private lastCommitByDesk = new Map<DeskId, string>();
  private staleRibbonBg!: Phaser.GameObjects.Rectangle;
  private staleRibbonText!: Phaser.GameObjects.Text;
  private animElapsed = 0;
  /** False until create() has run; Phaser injects its plugins only after booting. */
  private ready = false;

  constructor(config: OfficeSceneConfig) {
    super({ key: 'OfficeScene' });
    this.currentView = config.initialView;
    this.seated = seatDesks(config.initialView.desks);
    this.selectedDeskId = config.initialSelectedDesk;
    this.reducedMotion = config.reducedMotion;
    this.onSelectDesk = config.onSelectDesk;
  }

  create(): void {
    this.drawOfficeArchitecture();

    // 1. Floor selection mats (behind characters and desks)
    for (const cfg of STATIONS) {
      this.createStationBase(cfg);
    }

    // 2. Large 3x pixel characters (drawn behind desk front edge, above floor)
    for (const style of CHARACTERS) {
      const sprite = this.createBigPixelCharacter(style);
      this.characters.set(style.seat, sprite);
    }

    // 3. Foreground furniture (desks, monitors, meeting table, lamps) + bubbles & hit zones
    for (const cfg of STATIONS) {
      const visual = this.createStationForeground(cfg);
      this.stations.set(cfg.seat, visual);
    }

    this.folder = new WorkFolder(this);
    this.ambience = new Ambience(this);

    // 4. Compact stale ribbon only shown when refresh failed
    this.staleRibbonBg = this.add
      .rectangle(440, 22, 620, 28, 0x7f1d1d, 0.96)
      .setStrokeStyle(2, 0xfca5a5)
      .setDepth(50)
      .setVisible(false);
    this.staleRibbonText = this.add
      .text(440, 22, '', {
        fontFamily: 'ui-monospace, SFMono-Regular, Menlo, Consolas, monospace',
        fontSize: '12px',
        fontStyle: 'bold',
        color: '#fef2f2',
      })
      .setOrigin(0.5)
      .setDepth(51)
      .setVisible(false);

    // Seed initial commit SHAs so we detect future commits cleanly
    for (const desk of this.currentView.desks) {
      if (desk.task?.latestCommit?.sha) {
        this.lastCommitByDesk.set(desk.deskId, desk.task.latestCommit.sha);
      }
    }

    this.ready = true;
    this.applyView(true);
  }

  update(_time: number, delta: number): void {
    if (this.reducedMotion) {
      this.snapCharactersToFinalPoses();
      return;
    }

    this.animElapsed += delta;
    const walkSpeed = 165; // px per second
    const typingCycle = Math.sin(this.animElapsed / 180);
    const walkCycle = Math.sin(this.animElapsed / 110);
    this.ambience.draw(this.animElapsed);
    this.folder.animate(this.animElapsed);

    for (const [seat, char] of this.characters) {
      if (char.typingBurstMs > 0) {
        char.typingBurstMs = Math.max(0, char.typingBurstMs - delta);
      }

      const dx = char.targetX - char.container.x;
      const dy = char.targetY - char.container.y;
      const dist = Math.hypot(dx, dy);

      if (dist > 2) {
        const step = Math.min(dist, (walkSpeed * delta) / 1000);
        char.container.x += (dx / dist) * step;
        char.container.y += (dy / dist) * step;
        // Walking stride animation
        char.leftFoot.y = 30 + Math.round(walkCycle * 4);
        char.rightFoot.y = 30 - Math.round(walkCycle * 4);
        char.leftArm.y = 10 - Math.round(walkCycle * 3);
        char.rightArm.y = 10 + Math.round(walkCycle * 3);
        char.bodyG.y = -Math.abs(Math.round(walkCycle * 2));
      } else {
        char.container.x = char.targetX;
        char.container.y = char.targetY;
        char.leftFoot.y = 30;
        char.rightFoot.y = 30;

        // Nobody starts on a folder that has not arrived yet
        const activelyTyping =
          (char.isTyping && !this.folder.isOnItsWayTo(seat)) || char.typingBurstMs > 0;
        this.drawScreenLines(seat, activelyTyping);
        if (activelyTyping) {
          // Typing animation at desk: alternating hands + subtle nod
          char.leftArm.y = 10 + (typingCycle > 0 ? -4 : 1);
          char.rightArm.y = 10 + (typingCycle > 0 ? 1 : -4);
          char.bodyG.y = typingCycle > 0.4 ? -1 : 0;
          const visual = this.stations.get(seat);
          if (visual?.screenGlow) {
            visual.screenGlow.alpha = 0.72 + 0.16 * ((typingCycle + 1) / 2);
          }
        } else {
          // Everyone breathes in their own rhythm
          const breath = Math.sin(this.animElapsed / 620 + char.style.homeX) > 0.2 ? -1 : 0;
          char.leftArm.y = 10 + breath;
          char.rightArm.y = 10 + breath;
          char.bodyG.y = breath;
        }
      }
      char.eyelids.y = char.bodyG.y;
      char.eyelids.setVisible((this.animElapsed + char.style.homeX * 17) % 4300 < 130);

      // Depth-sort character smoothly relative to desks
      char.container.setDepth(Math.round(char.container.y / 10));
      this.showBubbleOnlyWhenHome(seat, char);
    }
  }

  private drawScreenLines(seat: Seat, typing: boolean): void {
    const visual = this.stations.get(seat);
    if (!visual?.screenLines) return;
    visual.screenLines.clear();
    if (!typing) return;
    const { x, y } = visual.config;
    const scrolled = Math.floor(this.animElapsed / 260);
    visual.screenLines.fillStyle(0x0f172a, 0.75);
    for (let row = 0; row < 4; row++) {
      const width = 10 + (((scrolled + row) * 7) % 23);
      visual.screenLines.fillRect(x - 18 + ((scrolled + row) % 3) * 3, y - 5 + row * 4, width, 2);
    }
  }

  /** A desk bubble belongs to the person sitting there, so hide it while they are away. */
  private showBubbleOnlyWhenHome(seat: Seat, char: CharacterSprite): void {
    const visual = this.stations.get(seat);
    if (!visual) return;
    const atHome =
      Math.hypot(
        char.container.x - char.style.homeX,
        char.container.y - char.style.homeY,
      ) <= 2 &&
      this.seated[seat] !== undefined &&
      !this.folder.isOnItsWayTo(seat);
    visual.bubbleBg.setVisible(atHome);
    visual.bubbleText.setVisible(atHome);
  }

  public setOfficeView(view: OfficeView): void {
    const prevCommits = new Map(this.lastCommitByDesk);
    this.currentView = view;
    this.seated = seatDesks(view.desks);

    if (this.ready) {
      // Detect newly appeared commits on builder desks to trigger typing burst
      for (const desk of view.desks) {
        const sha = desk.task?.latestCommit?.sha;
        if (sha) {
          const prev = prevCommits.get(desk.deskId);
          if (prev && prev !== sha) {
            for (const [seat, char] of this.characters) {
              if (this.seated[seat] === desk) char.typingBurstMs = 2600;
            }
          }
          this.lastCommitByDesk.set(desk.deskId, sha);
        }
      }
      this.applyView(false);
    }
  }

  public setSelectedDesk(deskId: DeskId): void {
    this.selectedDeskId = deskId;
    if (this.ready) {
      this.updateSelectionFrames();
    }
  }

  public setReducedMotion(reduced: boolean): void {
    this.reducedMotion = reduced;
    if (reduced && this.ready) {
      this.snapCharactersToFinalPoses();
      this.folder.settle();
      this.ambience.draw(this.animElapsed, true);
    }
  }

  private snapCharactersToFinalPoses(): void {
    for (const [seat, char] of this.characters) {
      char.container.x = char.targetX;
      char.container.y = char.targetY;
      char.leftArm.y = 10;
      char.rightArm.y = 10;
      char.leftFoot.y = 30;
      char.rightFoot.y = 30;
      char.bodyG.y = 0;
      char.eyelids.setVisible(false);
      this.drawScreenLines(seat, false);
      char.container.setDepth(Math.round(char.container.y / 10));
      this.showBubbleOnlyWhenHome(seat, char);

      const visual = this.stations.get(seat);
      const deskView = this.seated[seat];
      if (visual?.screenGlow) {
        visual.screenGlow.alpha = !deskView || deskView.stale ? 0.25 : 0.78;
      }
    }
  }

  private drawOfficeArchitecture(): void {
    const g = this.add.graphics().setDepth(0);

    // Warm studio wooden floor
    g.fillStyle(0x2b2622, 1);
    g.fillRect(0, 62, 608, 458);

    // Alternating wood floor planks
    for (let y = 62; y < 520; y += 22) {
      g.fillStyle(y % 44 === 0 ? 0x312b26 : 0x28231f, 1);
      g.fillRect(0, y, 608, 21);
      g.fillStyle(0x1f1b18, 0.55);
      g.fillRect(0, y + 21, 608, 1);
      // Staggered vertical plank joints
      const offset = ((y / 22) % 3) * 44;
      for (let x = offset; x < 608; x += 132) {
        g.fillRect(x, y, 1, 21);
      }
    }

    // Back wall with baseboard
    g.fillStyle(0x1c2434, 1);
    g.fillRect(0, 0, 880, 62);
    g.fillStyle(0x334155, 1);
    g.fillRect(0, 56, 880, 6);
    g.fillStyle(0x0f172a, 1);
    g.fillRect(0, 62, 880, 3);

    // Sunlit pixel windows on back wall
    const windows = [62, 208, 378, 690];
    for (const wx of windows) {
      g.fillStyle(0x0f172a, 1);
      g.fillRect(wx - 3, 10, 82, 38);
      g.fillStyle(0x38bdf8, 0.3);
      g.fillRect(wx, 13, 76, 32);
      // Soft window pane bars
      g.fillStyle(0x475569, 1);
      g.fillRect(wx + 37, 13, 3, 32);
      g.fillRect(wx, 28, 76, 2);
    }

    // Small pixel wall plaque
    g.fillStyle(0x0f172a, 1);
    g.fillRect(492, 16, 88, 26);
    g.lineStyle(2, 0x64748b, 1);
    g.strokeRect(492, 16, 88, 26);
    this.add
      .text(536, 29, 'AGENT OFFICE', {
        fontFamily: 'ui-monospace, SFMono-Regular, Menlo, Consolas, monospace',
        fontSize: '9px',
        fontStyle: 'bold',
        color: '#cbd5e1',
      })
      .setOrigin(0.5)
      .setDepth(1);

    // Woven teal rug under Meeting Table
    g.fillStyle(0x163938, 1);
    g.fillRoundedRect(318, 336, 228, 146, 12);
    g.lineStyle(3, 0x2dd4bf, 0.4);
    g.strokeRoundedRect(326, 344, 212, 130, 8);
    // Rug pixel fringe dots
    g.fillStyle(0x5eead4, 0.35);
    for (let ry = 350; ry <= 468; ry += 12) {
      g.fillRect(314, ry, 4, 4);
      g.fillRect(546, ry, 4, 4);
    }

    // Boss's office carpeted suite
    g.fillStyle(0x282136, 1);
    g.fillRect(608, 62, 272, 458);
    g.lineStyle(2, 0x4c3f63, 0.6);
    g.strokeRect(622, 78, 244, 424);

    // Glass & timber partition wall separating Boss's office with wide doorway
    g.fillStyle(0x475569, 1);
    g.fillRect(604, 62, 8, 178);
    g.fillRect(604, 334, 8, 186);
    g.fillStyle(0x94a3b8, 0.45);
    g.fillRect(606, 70, 4, 162);
    g.fillRect(606, 342, 4, 170);
    // Doorway threshold strip
    g.fillStyle(0x78716c, 1);
    g.fillRect(604, 240, 8, 94);

    // Executive bookshelf along right wall of Boss's office
    g.fillStyle(0x5c341d, 1);
    g.fillRect(838, 122, 28, 138);
    g.fillStyle(0x3f2313, 1);
    g.fillRect(842, 130, 20, 122);
    const bookColors = [0x38bdf8, 0xfbbf24, 0xf472b6, 0x34d399, 0xa78bfa];
    for (let shelf = 0; shelf < 4; shelf++) {
      const sy = 136 + shelf * 30;
      g.fillStyle(0x7c4524, 1);
      g.fillRect(842, sy + 18, 20, 4);
      for (let b = 0; b < 3; b++) {
        g.fillStyle(bookColors[(shelf + b) % bookColors.length]!, 1);
        g.fillRect(844 + b * 6, sy + 4, 4, 14);
      }
    }

    // Wall whiteboard in Boss's office
    g.fillStyle(0x0f172a, 1);
    g.fillRect(654, 78, 176, 56);
    g.fillStyle(0x1e293b, 1);
    g.fillRect(658, 82, 168, 48);
    g.lineStyle(2, 0x94a3b8, 1);
    g.strokeRect(658, 82, 168, 48);

    // Potted pixel plants around the office
    this.drawPixelPlant(g, 28, 84);
    this.drawPixelPlant(g, 28, 488);
    this.drawPixelPlant(g, 580, 84);
    this.drawPixelPlant(g, 634, 488);
    this.drawPixelPlant(g, 848, 488);
  }

  private drawPixelPlant(
    g: Phaser.GameObjects.Graphics,
    cx: number,
    cy: number,
  ): void {
    g.fillStyle(0x0f172a, 0.35);
    g.fillEllipse(cx, cy + 14, 24, 8);
    g.fillStyle(0xb45309, 1);
    g.fillRect(cx - 9, cy + 2, 18, 12);
    g.fillStyle(0xd97706, 1);
    g.fillRect(cx - 11, cy - 1, 22, 5);
    g.fillStyle(0x15803d, 1);
    g.fillRect(cx - 12, cy - 14, 8, 14);
    g.fillRect(cx + 4, cy - 14, 8, 14);
    g.fillStyle(0x22c55e, 1);
    g.fillRect(cx - 6, cy - 22, 12, 22);
    g.fillStyle(0x4ade80, 1);
    g.fillRect(cx - 3, cy - 25, 6, 8);
  }

  private createStationBase(cfg: StationConfig): void {
    const g = this.add.graphics().setDepth(2);
    // Subtle warm floor mat under each desk
    if (cfg.seat !== 'meeting-table' && cfg.seat !== 'boss-office') {
      g.fillStyle(0x1e293b, 0.45);
      g.fillRoundedRect(cfg.x - 86, cfg.y - 68, 172, 122, 10);
      // Office chair backrest peeking behind character
      g.fillStyle(0x334155, 1);
      g.fillRoundedRect(cfg.x - 26, cfg.y - 52, 52, 30, 6);
      g.fillStyle(0x475569, 1);
      g.fillRoundedRect(cfg.x - 22, cfg.y - 48, 44, 22, 4);
    } else if (cfg.seat === 'boss-office') {
      // Executive high-back chair
      g.fillStyle(0x1e293b, 1);
      g.fillRoundedRect(cfg.x - 30, cfg.y - 62, 60, 40, 8);
      g.fillStyle(0x334155, 1);
      g.fillRoundedRect(cfg.x - 24, cfg.y - 56, 48, 30, 5);
    }
  }

  private createBigPixelCharacter(style: CharacterStyle): CharacterSprite {
    const container = this.add.container(style.homeX, style.homeY);

    // 3x pixel character (~54px wide x 78px tall)
    const bodyG = this.add.graphics();

    // Ground shadow
    bodyG.fillStyle(0x020617, 0.45);
    bodyG.fillEllipse(0, 36, 46, 12);

    // Torso / shirt (36x28)
    bodyG.fillStyle(style.shirtShade, 1);
    bodyG.fillRect(-19, 2, 38, 26);
    bodyG.fillStyle(style.shirt, 1);
    bodyG.fillRect(-16, 2, 32, 24);

    if (style.hasBlazer) {
      // Boss blazer lapels + collar
      bodyG.fillStyle(0x1e293b, 1);
      bodyG.fillRect(-19, 2, 11, 26);
      bodyG.fillRect(8, 2, 11, 26);
      bodyG.fillStyle(0xe2e8f0, 1);
      bodyG.fillRect(-5, 2, 10, 6);
    } else {
      // Hoodie / collar accent
      bodyG.fillStyle(0xf8fafc, 0.25);
      bodyG.fillRect(-8, 2, 16, 5);
    }

    // Neck
    bodyG.fillStyle(style.skin, 1);
    bodyG.fillRect(-6, -4, 12, 7);

    // Head (32x30)
    bodyG.fillStyle(style.skin, 1);
    bodyG.fillRect(-16, -32, 32, 30);
    // Ear pixels
    bodyG.fillRect(-19, -20, 4, 9);
    bodyG.fillRect(15, -20, 4, 9);

    // Hair
    bodyG.fillStyle(style.hair, 1);
    bodyG.fillRect(-18, -38, 36, 12);
    bodyG.fillRect(-19, -30, 5, 11);
    bodyG.fillRect(14, -30, 5, 11);

    // Eyes
    bodyG.fillStyle(0x0f172a, 1);
    bodyG.fillRect(-9, -18, 5, 5);
    bodyG.fillRect(4, -18, 5, 5);
    // Eye shine
    bodyG.fillStyle(0xffffff, 1);
    bodyG.fillRect(-8, -18, 2, 2);
    bodyG.fillRect(5, -18, 2, 2);

    // Smile
    bodyG.fillStyle(0x7c2d12, 1);
    bodyG.fillRect(-4, -8, 8, 3);

    if (style.hasGlasses) {
      bodyG.lineStyle(2, 0xe2e8f0, 1);
      bodyG.strokeRect(-12, -21, 11, 10);
      bodyG.strokeRect(1, -21, 11, 10);
      bodyG.lineBetween(-1, -16, 1, -16);
    }

    if (style.hasHeadset) {
      bodyG.fillStyle(0x38bdf8, 1);
      bodyG.fillRect(-21, -23, 4, 12);
      bodyG.fillRect(17, -23, 4, 12);
      bodyG.fillRect(-18, -39, 36, 3);
      bodyG.fillRect(-19, -11, 10, 3);
    }

    const eyelids = this.add.graphics().setVisible(false);
    eyelids.fillStyle(style.skin, 1);
    eyelids.fillRect(-9, -18, 5, 4);
    eyelids.fillRect(4, -18, 5, 4);

    // Animated pixel arms (left & right)
    const leftArm = this.add.rectangle(-22, 10, 9, 18, style.shirt).setStrokeStyle(1, 0x0f172a);
    const rightArm = this.add.rectangle(22, 10, 9, 18, style.shirt).setStrokeStyle(1, 0x0f172a);

    // Animated pixel feet (for walking stride)
    const leftFoot = this.add.rectangle(-8, 30, 12, 9, style.pants).setStrokeStyle(1, 0x020617);
    const rightFoot = this.add.rectangle(8, 30, 12, 9, style.pants).setStrokeStyle(1, 0x020617);

    // Small review clipboard carried by the reviewer when reviewing
    let clipboard: Phaser.GameObjects.Rectangle | null = null;
    if (style.seat === 'reviewer') {
      clipboard = this.add
        .rectangle(26, 12, 12, 16, 0xfef08a)
        .setStrokeStyle(2, 0x92400e)
        .setVisible(false);
    }

    container.add([leftFoot, rightFoot, bodyG, eyelids, leftArm, rightArm]);
    if (clipboard) {
      container.add(clipboard);
    }
    container.setDepth(Math.round(style.homeY / 10));

    return {
      style,
      container,
      bodyG,
      leftArm,
      rightArm,
      leftFoot,
      rightFoot,
      eyelids,
      clipboard,
      targetX: style.homeX,
      targetY: style.homeY,
      isTyping: false,
      typingBurstMs: 0,
    };
  }

  private createStationForeground(cfg: StationConfig): StationVisual {
    const deskDepth = Math.round((cfg.y + 18) / 10);
    const art = this.add.graphics().setDepth(deskDepth);
    let screenGlow: Phaser.GameObjects.Rectangle | null = null;
    let bossBoardText: Phaser.GameObjects.Text | null = null;
    let meetingFolders: Phaser.GameObjects.Graphics | null = null;

    if (cfg.seat === 'meeting-table') {
      // Conference chairs around meeting table
      art.fillStyle(0x334155, 1);
      art.fillRoundedRect(cfg.x - 94, cfg.y - 20, 18, 34, 4);
      art.fillRoundedRect(cfg.x + 76, cfg.y - 20, 18, 34, 4);
      art.fillRoundedRect(cfg.x - 42, cfg.y - 52, 34, 16, 4);
      art.fillRoundedRect(cfg.x + 8, cfg.y - 52, 34, 16, 4);
      art.fillRoundedRect(cfg.x - 42, cfg.y + 34, 34, 16, 4);
      art.fillRoundedRect(cfg.x + 8, cfg.y + 34, 34, 16, 4);

      // Oval/rounded wooden meeting table
      art.fillStyle(0x0f172a, 0.35);
      art.fillRoundedRect(cfg.x - 74, cfg.y - 24, 148, 66, 18);
      art.fillStyle(0x6b3516, 1);
      art.fillRoundedRect(cfg.x - 76, cfg.y - 34, 152, 66, 18);
      art.fillStyle(0x8c4720, 1);
      art.fillRoundedRect(cfg.x - 70, cfg.y - 29, 140, 52, 14);
      art.lineStyle(2, 0xb45309, 0.5);
      art.strokeRoundedRect(cfg.x - 66, cfg.y - 25, 132, 44, 11);

      // Dynamic review folder stack drawn on top of meeting table
      meetingFolders = this.add.graphics().setDepth(deskDepth + 1);
    } else if (cfg.seat === 'boss-office') {
      // Executive mahogany desk
      art.fillStyle(0x0f172a, 0.4);
      art.fillRect(cfg.x - 84, cfg.y + 10, 168, 52);
      art.fillStyle(0x5c2410, 1);
      art.fillRect(cfg.x - 86, cfg.y, 172, 54);
      art.fillStyle(0x7c3116, 1);
      art.fillRect(cfg.x - 80, cfg.y + 4, 160, 38);
      // Desk brass inlay
      art.fillStyle(0xd97706, 0.7);
      art.fillRect(cfg.x - 72, cfg.y + 44, 144, 3);
      // Monitor & mug
      art.fillStyle(0x020617, 1);
      art.fillRect(cfg.x - 26, cfg.y - 8, 52, 26);
      art.fillStyle(0x475569, 1);
      art.fillRect(cfg.x - 8, cfg.y + 18, 16, 5);
      screenGlow = this.add
        .rectangle(cfg.x, cfg.y + 5, 44, 18, 0xfbbf24, 0.78)
        .setDepth(deskDepth + 1);
      art.fillStyle(0xf8fafc, 1);
      art.fillRect(cfg.x + 52, cfg.y + 14, 10, 12);

      // Wall whiteboard text
      bossBoardText = this.add
        .text(742, 106, '', {
          fontFamily: 'ui-monospace, SFMono-Regular, Menlo, Consolas, monospace',
          fontSize: '11px',
          fontStyle: 'bold',
          color: '#fde68a',
          align: 'center',
        })
        .setOrigin(0.5)
        .setDepth(3);
    } else {
      // Builder / reviewer wooden desk
      art.fillStyle(0x0f172a, 0.4);
      art.fillRect(cfg.x - 80, cfg.y + 10, 160, 44);
      art.fillStyle(0x713f12, 1);
      art.fillRect(cfg.x - 82, cfg.y, 164, 46);
      art.fillStyle(0x92400e, 1);
      art.fillRect(cfg.x - 76, cfg.y + 4, 152, 32);
      // Pixel monitor
      art.fillStyle(0x020617, 1);
      art.fillRect(cfg.x - 26, cfg.y - 12, 52, 28);
      art.fillStyle(0x475569, 1);
      art.fillRect(cfg.x - 8, cfg.y + 16, 16, 5);
      screenGlow = this.add
        .rectangle(cfg.x, cfg.y + 2, 44, 20, cfg.accent, 0.78)
        .setDepth(deskDepth + 1);
      // Keyboard + coffee mug
      art.fillStyle(0x1e293b, 1);
      art.fillRect(cfg.x - 22, cfg.y + 24, 44, 8);
      art.fillStyle(0xf8fafc, 1);
      art.fillRect(cfg.x - 62, cfg.y + 14, 9, 11);
    }

    const screenLines =
      screenGlow && cfg.seat !== 'boss-office'
        ? this.add.graphics().setDepth(deskDepth + 2)
        : null;

    // Nameplate below desk
    const nameBg = this.add
      .rectangle(cfg.nameX, cfg.nameY, 126, 22, 0x0f172a, 0.92)
      .setStrokeStyle(1.5, 0x475569)
      .setDepth(34);
    const nameText = this.add
      .text(cfg.nameX, cfg.nameY, '', {
        fontFamily: 'system-ui, -apple-system, Segoe UI, sans-serif',
        fontSize: '12px',
        fontStyle: 'bold',
        color: '#f8fafc',
      })
      .setOrigin(0.5)
      .setDepth(35);
    void nameBg;

    // Quiet clock badge (only visible after 24h without commit)
    const quietText = this.add
      .text(cfg.nameX, cfg.nameY + 18, '', {
        fontFamily: 'ui-monospace, SFMono-Regular, Menlo, Consolas, monospace',
        fontSize: '10px',
        fontStyle: 'bold',
        color: '#fde68a',
      })
      .setOrigin(0.5)
      .setDepth(35)
      .setVisible(false);

    // Physical test lamp on the desk (null for Boss's office)
    let lampGraphics: Phaser.GameObjects.Graphics | null = null;
    let lampText: Phaser.GameObjects.Text | null = null;
    if (cfg.lampX !== null && cfg.lampY !== null) {
      lampGraphics = this.add.graphics().setDepth(deskDepth + 3);
      lampText = this.add
        .text(cfg.lampX, cfg.lampY + 18, '', {
          fontFamily: 'ui-monospace, SFMono-Regular, Menlo, Consolas, monospace',
          fontSize: '9px',
          fontStyle: 'bold',
          color: '#e2e8f0',
          backgroundColor: '#0f172a',
          padding: { x: 3, y: 1 },
        })
        .setOrigin(0.5)
        .setDepth(deskDepth + 4)
        .setVisible(false);
    }

    // Short status bubble floating above each desk
    const bubbleBg = this.add.graphics().setDepth(38);
    const bubbleText = this.add
      .text(cfg.bubbleX, cfg.bubbleY, '', {
        fontFamily: 'system-ui, -apple-system, Segoe UI, sans-serif',
        fontSize: '11px',
        fontStyle: 'bold',
        color: '#f8fafc',
      })
      .setOrigin(0.5)
      .setDepth(39);

    // High-contrast selection highlight frame
    const selectionFrame = this.add.graphics().setDepth(42);

    // Clickable hit target
    const select = this.onSelectDesk;
    if (select) {
      const hitZone = this.add
        .rectangle(cfg.x, cfg.y, cfg.hitWidth, cfg.hitHeight, 0xffffff, 0)
        .setDepth(44)
        .setInteractive({ useHandCursor: true });
      hitZone.on('pointerdown', () => {
        const desk = this.seated[cfg.seat];
        if (!desk) return;
        this.selectedDeskId = desk.deskId;
        this.updateSelectionFrames();
        select(desk.deskId);
      });
    }

    return {
      config: cfg,
      selectionFrame,
      bubbleBg,
      bubbleText,
      lampGraphics,
      lampText,
      screenGlow,
      screenLines,
      quietText,
      nameText,
      bossBoardText,
      meetingFolders,
    };
  }

  private drawDeskLamp(
    g: Phaser.GameObjects.Graphics,
    x: number,
    y: number,
    color: LampColor,
  ): void {
    const style = LAMP_STYLES[color];
    g.clear();
    // Lamp base & post
    g.fillStyle(0x1e293b, 1);
    g.fillRect(x - 8, y + 6, 16, 4);
    g.fillStyle(0x64748b, 1);
    g.fillRect(x - 2, y, 4, 7);

    // Distinct shape + colour lamp head (never colour alone)
    g.fillStyle(style.fill, 1);
    g.lineStyle(2, style.stroke, 1);
    if (color === 'green') {
      g.fillCircle(x, y - 5, 8);
      g.strokeCircle(x, y - 5, 8);
    } else if (color === 'amber') {
      g.fillPoints(
        [
          new Phaser.Geom.Point(x, y - 14),
          new Phaser.Geom.Point(x + 9, y - 5),
          new Phaser.Geom.Point(x, y + 4),
          new Phaser.Geom.Point(x - 9, y - 5),
        ],
        true,
      );
      g.strokePoints(
        [
          new Phaser.Geom.Point(x, y - 14),
          new Phaser.Geom.Point(x + 9, y - 5),
          new Phaser.Geom.Point(x, y + 4),
          new Phaser.Geom.Point(x - 9, y - 5),
        ],
        true,
      );
    } else if (color === 'red') {
      g.fillRect(x - 8, y - 13, 16, 16);
      g.strokeRect(x - 8, y - 13, 16, 16);
    } else {
      g.fillCircle(x, y - 5, 8);
      g.strokeCircle(x, y - 5, 8);
      g.fillStyle(0x0f172a, 1);
      g.fillCircle(x, y - 5, 3);
    }
  }

  private drawStatusBubble(
    g: Phaser.GameObjects.Graphics,
    textObj: Phaser.GameObjects.Text,
    x: number,
    y: number,
    label: string,
    deskView: DeskView,
  ): void {
    textObj.setText(label);
    const padX = 10;
    const padY = 5;
    const w = Math.max(76, Math.min(204, Math.ceil(textObj.width + padX * 2)));
    const h = Math.ceil(textObj.height + padY * 2);

    let bgFill = 0x0f172a;
    let borderCol = 0x64748b;
    let textHex = '#f8fafc';

    if (deskView.stale) {
      bgFill = 0x7f1d1d;
      borderCol = 0xfca5a5;
      textHex = '#fef2f2';
    } else if (deskView.statusLabel === 'Not enabled') {
      bgFill = 0x1e293b;
      borderCol = 0x475569;
      textHex = '#94a3b8';
    } else if (deskView.statusLabel === 'Available') {
      bgFill = 0x1e293b;
      borderCol = 0x64748b;
      textHex = '#cbd5e1';
    } else if (deskView.nextRole === 'boss') {
      bgFill = 0x422006;
      borderCol = 0xfbbf24;
      textHex = '#fef3c7';
    } else if (deskView.nextRole === 'reviewer') {
      bgFill = 0x500724;
      borderCol = 0xf472b6;
      textHex = '#fce7f3';
    } else if (deskView.nextRole === 'builder') {
      bgFill = 0x0c2d48;
      borderCol = 0x38bdf8;
      textHex = '#e0f2fe';
    }

    textObj.setColor(textHex);
    g.clear();
    g.fillStyle(bgFill, 0.95);
    g.lineStyle(2, borderCol, 1);
    g.fillRoundedRect(x - w / 2, y - h / 2, w, h, 8);
    g.strokeRoundedRect(x - w / 2, y - h / 2, w, h, 8);
    // Speech bubble pointer tail pointing down toward the desk
    g.fillStyle(bgFill, 1);
    g.fillTriangle(x - 6, y + h / 2 - 1, x + 6, y + h / 2 - 1, x, y + h / 2 + 7);
    g.lineStyle(2, borderCol, 1);
    g.lineBetween(x - 6, y + h / 2, x, y + h / 2 + 7);
    g.lineBetween(x + 6, y + h / 2, x, y + h / 2 + 7);
  }

  private applyView(isInitial: boolean): void {
    const view = this.currentView;

    if (view.stale) {
      this.staleRibbonBg.setVisible(true);
      this.staleRibbonText
        .setText(`⚠ ${view.staleNotice}`)
        .setVisible(true);
    } else {
      this.staleRibbonBg.setVisible(false);
      this.staleRibbonText.setVisible(false);
    }

    for (const [seat, visual] of this.stations) {
      const deskView = this.seated[seat];
      visual.nameText.setText(deskView?.label ?? 'Free desk').setScale(1);
      // Long names shrink to fit the nameplate
      visual.nameText.setScale(Math.min(1, 118 / visual.nameText.width));
      if (!deskView) {
        visual.bubbleBg.setVisible(false);
        visual.bubbleText.setVisible(false);
        visual.lampGraphics?.clear();
        visual.lampText?.setVisible(false);
        visual.quietText.setVisible(false);
        visual.screenGlow?.setAlpha(0.2);
        continue;
      }

      // Update short status bubble above desk
      this.drawStatusBubble(
        visual.bubbleBg,
        visual.bubbleText,
        visual.config.bubbleX,
        visual.config.bubbleY,
        deskView.roomBubble,
        deskView,
      );
      visual.bubbleBg.setVisible(deskView.roomBubble !== '');

      // Update test lamp ONLY if this station has a test lamp AND tests exist
      if (
        visual.lampGraphics &&
        visual.lampText &&
        visual.config.lampX !== null &&
        visual.config.lampY !== null
      ) {
        if (deskView.lampColor && deskView.lampLabel) {
          const style = LAMP_STYLES[deskView.lampColor];
          this.drawDeskLamp(
            visual.lampGraphics,
            visual.config.lampX,
            visual.config.lampY,
            deskView.lampColor,
          );
          visual.lampText
            .setText(`${style.symbol} ${style.short}`)
            .setColor(style.textHex)
            .setVisible(true);
        } else {
          visual.lampGraphics.clear();
          visual.lampText.setVisible(false);
        }
      }

      // Quiet clock indicator
      if (deskView.quietClock && deskView.quietHours !== null) {
        visual.quietText.setText(`Quiet ${deskView.quietHours}h`).setVisible(true);
      } else {
        visual.quietText.setVisible(false);
      }

      // Monitor screen glow
      if (visual.screenGlow) {
        if (deskView.stale || !deskView.enabled) {
          visual.screenGlow.setAlpha(0.2);
        } else if (!deskView.task && seat !== 'boss-office') {
          visual.screenGlow.setAlpha(0.35);
        } else {
          visual.screenGlow.setAlpha(0.8);
        }
      }

      // Boss whiteboard summary
      if (visual.bossBoardText) {
        if (view.queueUnavailable) {
          visual.bossBoardText
            .setText('QUEUES\nUNAVAILABLE')
            .setColor('#fca5a5');
        } else {
          visual.bossBoardText
            .setText(
              `READY: ${view.readyToInspect.length}\nDECISIONS: ${view.decisionsNeeded.length}`,
            )
            .setColor('#fde68a');
        }
      }

      // Meeting table review folders (one pixel folder per waiting task)
      if (visual.meetingFolders) {
        visual.meetingFolders.clear();
        // A folder on its way is drawn by itself
        const count = view.stale || view.handoff ? 0 : Math.min(3, view.waitingForAstra.length);
        for (let i = 0; i < count; i++) {
          const fx = visual.config.x - 28 + i * 24;
          const fy = visual.config.y - 14;
          visual.meetingFolders.fillStyle(0xfef08a, 1);
          visual.meetingFolders.fillRect(fx, fy, 18, 22);
          visual.meetingFolders.lineStyle(1.5, 0x92400e, 1);
          visual.meetingFolders.strokeRect(fx, fy, 18, 22);
        }
      }
    }

    // Update character movement targets & typing state
    for (const [seat, char] of this.characters) {
      const deskView = this.seated[seat];
      char.container.setVisible(deskView !== undefined);
      if (!deskView) {
        char.isTyping = false;
        continue;
      }

      // Dim character when desk is Not enabled
      char.container.setAlpha(deskView.enabled ? 1 : 0.35);

      const ownsReview =
        !view.stale &&
        deskView.activity === 'walking-to-review';

      if (ownsReview) {
        char.targetX = char.style.meetingX;
        char.targetY = char.style.meetingY;
        char.isTyping = false;
        if (char.clipboard) char.clipboard.setVisible(true);
      } else {
        char.targetX = char.style.homeX;
        char.targetY = char.style.homeY;
        char.isTyping = !view.stale && deskView.activity === 'typing';
        if (char.clipboard) char.clipboard.setVisible(false);
      }
    }

    const { handoff } = view;
    const folderSeat = [...this.stations.keys()].find(
      (seat) => handoff && this.seated[seat]?.deskId === handoff.at,
    );
    const reading = view.desks.some(({ activity }) => activity === 'walking-to-review');
    this.folder.show(handoff, folderSeat, reading, isInitial || this.reducedMotion);

    if (isInitial || this.reducedMotion) {
      this.snapCharactersToFinalPoses();
    }

    this.updateSelectionFrames();
  }

  private updateSelectionFrames(): void {
    for (const [seat, visual] of this.stations) {
      const g = visual.selectionFrame;
      g.clear();
      if (this.seated[seat]?.deskId === this.selectedDeskId) {
        const { x, y, hitWidth, hitHeight } = visual.config;
        const left = x - hitWidth / 2;
        const [top, bottom] = visual.config.frame ?? [y - hitHeight / 2, y + hitHeight / 2];
        const right = x + hitWidth / 2;
        const c = 14;

        g.lineStyle(2, 0xfde047, 0.85);
        g.strokeRoundedRect(left, top, hitWidth, bottom - top, 10);

        g.lineStyle(4, 0xffffff, 1);
        g.lineBetween(left - 2, top - 2, left - 2 + c, top - 2);
        g.lineBetween(left - 2, top - 2, left - 2, top - 2 + c);
        g.lineBetween(right + 2, top - 2, right + 2 - c, top - 2);
        g.lineBetween(right + 2, top - 2, right + 2, top - 2 + c);
        g.lineBetween(left - 2, bottom + 2, left - 2 + c, bottom + 2);
        g.lineBetween(left - 2, bottom + 2, left - 2, bottom + 2 - c);
        g.lineBetween(right + 2, bottom + 2, right + 2 - c, bottom + 2);
        g.lineBetween(right + 2, bottom + 2, right + 2, bottom + 2 - c);
      }
    }
  }
}
