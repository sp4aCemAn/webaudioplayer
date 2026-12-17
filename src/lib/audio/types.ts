/** Shared contracts for the local-only audio player. Types/constants only. */

export const SPECTRUM_BIN_COUNT = 64;

export type PlayerStatus = "idle" | "playing" | "paused";
export type RepeatMode = "off" | "all" | "one";

export interface Track {
  id: string;
  file: File;
  /** Object URL for `file`; revoked by the engine on remove/clear. */
  url: string;
  title: string;
  artist: string | null;
  /** Album tag, or null until/unless the file provides one. */
  album: string | null;
  /** Release year tag, or null until/unless the file provides one. */
  year: string | null;
  /** Genre tag, or null until/unless the file provides one. */
  genre: string | null;
  /** Seconds, or null until probed. */
  duration: number | null;
  /** MIME type reported by the browser ("" when unknown). */
  mimeType: string;
}

export interface PlayerError {
  /** Increases by one per error so the UI can react to repeated messages. */
  seq: number;
  trackId: string | null;
  message: string;
}

export interface PlayerSnapshot {
  tracks: readonly Track[];
  currentId: string | null;
  status: PlayerStatus;
  /** Seconds, updated on `timeupdate` (~4 Hz). Poll `engine.position` for per-frame UI. */
  currentTime: number;
  /** Duration of the current track in seconds (0 when unknown). */
  duration: number;
  /** 0..1 */
  volume: number;
  muted: boolean;
  shuffle: boolean;
  repeat: RepeatMode;
  error: PlayerError | null;
  /** True once the Web Audio analyser graph is running. */
  webAudio: boolean;
}

export interface SkippedFile {
  name: string;
  reason: string;
}

export interface AddFilesResult {
  added: Track[];
  skipped: SkippedFile[];
}

export interface AudioAnalysisFrame {
  /** All 0..1. */
  level: number;
  bass: number;
  mid: number;
  treble: number;
  beat: number;
  /** SPECTRUM_BIN_COUNT log-spaced values (0..1). Reused buffer: copy before retaining. */
  spectrum: Float32Array;
}

export interface AudioEngine {
  readonly snapshot: PlayerSnapshot;
  /** Live playback position in seconds (safe to poll every frame). */
  readonly position: number;
  /** Stable identity (class property arrow function) so useSyncExternalStore works. */
  subscribe(listener: () => void): () => void;
  subscribeAnalysis(listener: (frame: AudioAnalysisFrame) => void): () => void;
  addFiles(files: FileList | readonly File[]): AddFilesResult;
  removeTrack(id: string): void;
  clearPlaylist(): void;
  playTrack(id: string): void;
  play(): void;
  pause(): void;
  togglePlay(): void;
  stop(): void;
  next(): void;
  prev(): void;
  seek(seconds: number): void;
  setVolume(volume: number): void;
  setMuted(muted: boolean): void;
  toggleMute(): void;
  setShuffle(on: boolean): void;
  toggleShuffle(): void;
  setRepeat(mode: RepeatMode): void;
  /** off → all → one → off */
  cycleRepeat(): void;
}
