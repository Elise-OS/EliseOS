import { describe, expect, it, vi } from 'vitest';
import { createAudioRecovery, isPlaybackFailure } from './audio-recovery';

function fakePlayer(overrides: Record<string, unknown> = {}) {
  const player = {
    currentTime: 0,
    ended: false,
    error: null as MediaError | null,
    load: vi.fn(() => {
      player.currentTime = 0;
      player.error = null;
      player.ended = false;
    }),
    play: vi.fn(() => Promise.resolve()),
    ...overrides,
  };
  return player;
}

describe('radio on the TV after an Internet cut', () => {
  it('leaves a station that is playing alone', () => {
    const player = fakePlayer();
    const recovery = createAudioRecovery(player, true);
    for (let check = 1; check <= 5; check += 1) {
      player.currentTime = check * 15;
      expect(recovery.check()).toBe(false);
    }
    expect(player.load).not.toHaveBeenCalled();
  });

  it('reconnects at each check while the station reports an error', () => {
    const player = fakePlayer({ error: { code: 2 } });
    const recovery = createAudioRecovery(player, true);
    expect(recovery.check()).toBe(true);
    player.error = { code: 2 } as MediaError;
    expect(recovery.check()).toBe(true);
  });

  it('reconnects a station that goes silent without an error, after a fair delay', () => {
    const player = fakePlayer({ currentTime: 120 });
    const recovery = createAudioRecovery(player, true);
    expect(recovery.check()).toBe(false);
    expect(recovery.check()).toBe(true);
  });

  it('reconnects a live station whose stream was closed', () => {
    const player = fakePlayer({ currentTime: 40, ended: true });
    expect(createAudioRecovery(player, true).check()).toBe(true);
  });

  it('never replays a finished episode', () => {
    const player = fakePlayer({ currentTime: 900, ended: true });
    const recovery = createAudioRecovery(player, false);
    for (let check = 0; check < 4; check += 1) expect(recovery.check()).toBe(false);
  });

  it('resumes an interrupted episode where it stopped', () => {
    const player = fakePlayer({ currentTime: 300, error: { code: 2 } });
    expect(createAudioRecovery(player, false).check()).toBe(true);
    expect(player.currentTime).toBe(300);
  });

  it('does not take a pause or a station change for a failure', () => {
    expect(isPlaybackFailure(new DOMException('interrupted', 'AbortError'))).toBe(false);
    expect(isPlaybackFailure(new DOMException('no source', 'NotSupportedError'))).toBe(true);
  });
});
