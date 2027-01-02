import { STEP_IDS } from './story';

export interface PlayerState {
  index: number;
  playing: boolean;
}

/** `advance` is the replay moving on by itself. A number jumps to that step. */
export type PlayerAction = 'play' | 'pause' | 'back' | 'next' | 'restart' | 'advance' | number;

export const START: PlayerState = { index: 0, playing: false };
const LAST = STEP_IDS.length - 1;

export function player(state: PlayerState, action: PlayerAction): PlayerState {
  const at = (index: number): PlayerState => ({
    index: Math.min(LAST, Math.max(0, index)),
    playing: false,
  });
  switch (action) {
    case 'play':
      // At the end there is nothing left to play, so it starts over
      return { index: state.index < LAST ? state.index : 0, playing: true };
    case 'pause':
      return at(state.index);
    case 'back':
      return at(state.index - 1);
    case 'next':
      return at(state.index + 1);
    case 'restart':
      return START;
    case 'advance':
      return { ...at(state.index + 1), playing: state.playing && state.index + 1 < LAST };
    default:
      return at(action);
  }
}
