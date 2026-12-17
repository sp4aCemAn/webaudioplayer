import type { AudioEngine, PlayerSnapshot } from "./types";

// STUB: replaced wholesale by the audio-engine workstream. Lets the UI
// workstreams type-check before the real engine lands.
const INITIAL: PlayerSnapshot = {
  tracks: [],
  currentId: null,
  status: "idle",
  currentTime: 0,
  duration: 0,
  volume: 1,
  muted: false,
  shuffle: false,
  repeat: "off",
  error: null,
  webAudio: false,
};

let instance: AudioEngine | null = null;

export function getAudioEngine(): AudioEngine {
  if (!instance) {
    const noop = () => {};
    instance = {
      snapshot: INITIAL,
      position: 0,
      subscribe: () => noop,
      subscribeAnalysis: () => noop,
      addFiles: () => ({ added: [], skipped: [] }),
      removeTrack: noop,
      clearPlaylist: noop,
      playTrack: noop,
      play: noop,
      pause: noop,
      togglePlay: noop,
      stop: noop,
      next: noop,
      prev: noop,
      seek: noop,
      setVolume: noop,
      setMuted: noop,
      toggleMute: noop,
      setShuffle: noop,
      toggleShuffle: noop,
      setRepeat: noop,
      cycleRepeat: noop,
    };
  }
  return instance;
}
