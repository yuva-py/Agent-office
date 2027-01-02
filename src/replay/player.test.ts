import { describe, expect, it } from 'vitest';
import { player, START } from './player';

describe('player', () => {
  it('plays to the end and stops there', () => {
    let state = player(START, 'play');
    const seen = [state.index];
    while (state.playing) {
      state = player(state, 'advance');
      seen.push(state.index);
    }
    expect(seen).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8]);
  });

  it('starts over when it is played at the end', () => {
    expect(player({ index: 8, playing: false }, 'play')).toEqual({ index: 0, playing: true });
  });

  it('pauses on every step that a person chooses', () => {
    const playing = { index: 3, playing: true };
    expect(player(playing, 'next')).toEqual({ index: 4, playing: false });
    expect(player(playing, 'back')).toEqual({ index: 2, playing: false });
    expect(player(playing, 6)).toEqual({ index: 6, playing: false });
    expect(player(playing, 99)).toEqual({ index: 8, playing: false });
  });

  it('does not move by itself while it is paused', () => {
    expect(player({ index: 3, playing: false }, 'advance').playing).toBe(false);
  });
});
