/** How often the TV checks that the radio is really playing. */
export const AUDIO_CHECK_MS = 15_000;
/** Checks without progress before a silent station is restarted: a slow start gets 30 s. */
const STALLED_CHECKS = 2;

type AudioPlayer = Pick<HTMLMediaElement, 'currentTime' | 'ended' | 'error' | 'load' | 'play'>;

/**
 * Restarts a radio that went silent after an Internet cut. The browser never reconnects by itself,
 * and the resident has no remote control to do it.
 */
export function createAudioRecovery(player: AudioPlayer, live: boolean) {
  let lastPosition = player.currentTime;
  let stalledChecks = 0;
  return {
    check(): boolean {
      // A finished episode stays finished; a live station has no end, only a lost connection.
      if (player.ended && !live) return false;
      const position = player.currentTime;
      stalledChecks = position === lastPosition ? stalledChecks + 1 : 0;
      lastPosition = position;
      if (!player.error && !player.ended && stalledChecks < STALLED_CHECKS) return false;
      player.load();
      if (!live) player.currentTime = position;
      lastPosition = player.currentTime;
      stalledChecks = 0;
      return true;
    },
  };
}

/** Pausing or changing station interrupts `play()`: that is expected, not a broken station. */
export function isPlaybackFailure(error: unknown): boolean {
  return !(error instanceof DOMException && error.name === 'AbortError');
}
