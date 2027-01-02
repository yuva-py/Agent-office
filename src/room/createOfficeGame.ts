import Phaser from 'phaser';
import type { DeskId } from '../state/types';
import type { OfficeView } from '../state/view';
import { OfficeScene } from './OfficeScene';

export interface OfficeRoomController {
  updateView: (view: OfficeView) => void;
  setSelectedDesk: (deskId: DeskId) => void;
  setReducedMotion: (reduced: boolean) => void;
  destroy: () => void;
}

export function createOfficeRoom(options: {
  parent: HTMLElement;
  initialView: OfficeView;
  initialSelectedDesk: DeskId;
  reducedMotion: boolean;
  onSelectDesk?: (deskId: DeskId) => void;
}): OfficeRoomController {
  const scene = new OfficeScene({
    initialView: options.initialView,
    initialSelectedDesk: options.initialSelectedDesk,
    reducedMotion: options.reducedMotion,
    onSelectDesk: options.onSelectDesk,
  });

  const game = new Phaser.Game({
    type: Phaser.AUTO,
    parent: options.parent,
    width: 880,
    height: 520,
    backgroundColor: '#1c2434',
    pixelArt: true,
    antialias: false,
    scale: {
      parent: options.parent,
      mode: Phaser.Scale.FIT,
      autoCenter: Phaser.Scale.NO_CENTER,
      expandParent: false,
      width: 880,
      height: 520,
    },
    scene: [scene],
  });

  // Keep Phaser's input bounds synced with container size without letting canvas overflow
  const resizeObserver = new ResizeObserver(() => {
    game.scale.refresh();
  });
  resizeObserver.observe(options.parent);

  return {
    updateView(view: OfficeView) {
      scene.setOfficeView(view);
    },
    setSelectedDesk(deskId: DeskId) {
      scene.setSelectedDesk(deskId);
    },
    setReducedMotion(reduced: boolean) {
      scene.setReducedMotion(reduced);
    },
    destroy() {
      resizeObserver.disconnect();
      game.destroy(true);
    },
  };
}
