/** Singleton audio engine: playback, playlist lifecycle, Web Audio analyser. */

import {
  computeFrame,
  createAnalysisState,
  decayFrame,
  resetFrame,
  type AnalysisState,
} from "./analysis";
import { classifyAudioFile, fileKey, parseTrackName } from "./files";
import { readFileMetadata, type TrackTags } from "./metadata";
import { probeDurations } from "./probe";
import { pickNext, pickPrev } from "./sequencer";
import type {
  AddFilesResult,
  AudioAnalysisFrame,
  AudioEngine,
  PlayerError,
  PlayerSnapshot,
  PlayerStatus,
  RepeatMode,
  SkippedFile,
  Track,
} from "./types";

const PREFS_KEY = "player:prefs";
const ANALYSIS_SILENCE_THRESHOLD = 0.001;

interface StoredPrefs {
  volume?: unknown;
  muted?: unknown;
  shuffle?: unknown;
  repeat?: unknown;
}

let fallbackIdCounter = 0;

function createTrackId(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  fallbackIdCounter += 1;
  return `track-${Date.now().toString(36)}-${fallbackIdCounter}-${Math.random()
    .toString(36)
    .slice(2, 10)}`;
}

function shuffleIds(ids: readonly string[]): string[] {
  const result = ids.slice();
  for (let i = result.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    const tmp = result[i];
    result[i] = result[j];
    result[j] = tmp;
  }
  return result;
}

function isRepeatMode(value: unknown): value is RepeatMode {
  return value === "off" || value === "all" || value === "one";
}

function clampVolume(value: number): number {
  if (!Number.isFinite(value)) return 1;
  if (value < 0) return 0;
  if (value > 1) return 1;
  return value;
}

export class AudioEngineImpl implements AudioEngine {
  private tracks: Track[] = [];
  private currentId: string | null = null;
  private status: PlayerStatus = "idle";
  private currentTime = 0;
  private duration = 0;
  private volume = 1;
  private muted = false;
  private shuffle = false;
  private repeat: RepeatMode = "off";
  private error: PlayerError | null = null;
  private webAudio = false;
  private errorSeq = 0;

  private currentSnapshot: PlayerSnapshot;

  private listeners = new Set<() => void>();
  private analysisListeners = new Set<(frame: AudioAnalysisFrame) => void>();

  private audio: HTMLAudioElement | null = null;
  private ctx: AudioContext | null = null;
  private analyser: AnalyserNode | null = null;
  private gainNode: GainNode | null = null;
  private sourceNode: MediaElementAudioSourceNode | null = null;
  private freqData: Uint8Array<ArrayBuffer> | null = null;
  private graphAttempted = false;

  private analysisState: AnalysisState = createAnalysisState();
  private rafId: number | null = null;
  private lastTickTimestamp: number | null = null;

  private failedIds = new Set<string>();
  private shuffleBag: string[] | null = null;
  private playHistory: string[] = [];
  private detaching = false;
  private prefsLoaded = false;

  constructor() {
    this.currentSnapshot = {
      tracks: this.tracks,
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

    // Load persisted preferences after hydration so server and first client
    // render agree, and never touch browser APIs during server prerender.
    if (typeof window !== "undefined") {
      window.setTimeout(() => {
        if (!this.prefsLoaded) {
          this.ensureClient();
          this.emit();
        }
      }, 0);
    }
  }

  get snapshot(): PlayerSnapshot {
    return this.currentSnapshot;
  }

  get position(): number {
    const audio = this.audio;
    if (!audio) return this.currentTime;
    const time = audio.currentTime;
    return typeof time === "number" && Number.isFinite(time) ? time : this.currentTime;
  }

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  subscribeAnalysis = (listener: (frame: AudioAnalysisFrame) => void): (() => void) => {
    this.analysisListeners.add(listener);
    return () => {
      this.analysisListeners.delete(listener);
    };
  };

  addFiles = (files: FileList | readonly File[]): AddFilesResult => {
    if (typeof window === "undefined") return { added: [], skipped: [] };
    this.ensureClient();
    const audio = this.ensureAudio();
    const canPlay = (mime: string): string => (audio ? audio.canPlayType(mime) : "");

    const list = Array.from(files as ArrayLike<File>);
    const existing = new Set<string>(this.tracks.map((track) => fileKey(track.file)));
    const added: Track[] = [];
    const skipped: SkippedFile[] = [];

    for (const file of list) {
      const key = fileKey(file);
      if (existing.has(key)) {
        skipped.push({ name: file.name, reason: "already in the playlist" });
        continue;
      }
      const classification = classifyAudioFile(file, canPlay);
      if (!classification.ok) {
        skipped.push({ name: file.name, reason: classification.reason });
        continue;
      }
      existing.add(key);
      const parsed = parseTrackName(file.name);
      const track: Track = {
        id: createTrackId(),
        file,
        url: URL.createObjectURL(file),
        title: parsed.title,
        artist: parsed.artist,
        album: null,
        year: null,
        genre: null,
        duration: null,
        mimeType: file.type ?? "",
      };
      added.push(track);
    }

    if (added.length === 0) return { added, skipped };

    this.tracks = [...this.tracks, ...added];

    if (this.shuffle) {
      this.ensureShuffleBag();
      if (this.shuffleBag) {
        for (const track of added) {
          if (track.id === this.currentId) continue;
          const position = Math.floor(Math.random() * (this.shuffleBag.length + 1));
          this.shuffleBag.splice(position, 0, track.id);
        }
      }
    }

    if (this.currentId === null) {
      const first = added[0];
      this.currentId = first.id;
      this.currentTime = 0;
      this.duration = first.duration ?? 0;
      if (this.shuffle) {
        this.shuffleBag = this.shuffleBag
          ? this.shuffleBag.filter((id) => id !== first.id)
          : null;
      }
    }

    this.emit();
    probeDurations(added, (id, seconds) => {
      this.updateTrackDuration(id, seconds);
    });
    for (const track of added) {
      void readFileMetadata(track.file)
        .then((tags) => {
          this.updateTrackMetadata(track.id, tags);
        })
        .catch(() => {
          // Tag extraction is best-effort; filename-derived values remain.
        });
    }

    return { added, skipped };
  };

  removeTrack = (id: string): void => {
    if (typeof window === "undefined") return;
    const index = this.tracks.findIndex((track) => track.id === id);
    if (index < 0) return;
    this.ensureClient();

    const removed = this.tracks[index];
    const wasCurrent = this.currentId === id;
    const wasPlaying = this.status === "playing";
    const remaining = this.tracks.filter((track) => track.id !== id);

    this.tracks = remaining;
    this.failedIds.delete(id);
    this.playHistory = this.playHistory.filter((entry) => entry !== id);
    if (this.shuffleBag) this.shuffleBag = this.shuffleBag.filter((entry) => entry !== id);

    if (!wasCurrent) {
      this.emit();
      URL.revokeObjectURL(removed.url);
      return;
    }

    this.detachSource();
    this.currentId = null;
    this.currentTime = 0;
    this.duration = 0;

    if (remaining.length > 0) {
      const nextTrack = remaining[Math.min(index, remaining.length - 1)];
      if (wasPlaying) {
        this.loadTrack(nextTrack, true, false);
      } else {
        this.currentId = nextTrack.id;
        this.currentTime = 0;
        this.duration = nextTrack.duration ?? 0;
        if (this.shuffleBag) {
          this.shuffleBag = this.shuffleBag.filter((entry) => entry !== nextTrack.id);
        }
        this.emit();
      }
    } else {
      this.status = "idle";
      this.emit();
      this.ensureDecayLoop();
    }

    URL.revokeObjectURL(removed.url);
  };

  clearPlaylist = (): void => {
    if (typeof window === "undefined") return;
    const oldTracks = this.tracks;
    this.detachSource();

    this.tracks = [];
    this.currentId = null;
    this.currentTime = 0;
    this.duration = 0;
    this.status = "idle";
    this.failedIds.clear();
    this.playHistory = [];
    this.shuffleBag = null;

    for (const track of oldTracks) {
      URL.revokeObjectURL(track.url);
    }

    this.emit();
    this.ensureDecayLoop();
  };

  playTrack = (id: string): void => {
    if (typeof window === "undefined") return;
    const track = this.tracks.find((entry) => entry.id === id);
    if (!track) return;
    this.ensureClient();
    this.ensureGraph();
    const audio = this.audio;
    if (!audio) return;

    this.failedIds.delete(id);

    if (this.currentId === id && audio.getAttribute("src") === track.url) {
      if (audio.ended) {
        try {
          audio.currentTime = 0;
        } catch {
          // Ignore seek failures on unloaded media.
        }
        this.currentTime = 0;
      }
      this.playElement();
      return;
    }

    this.loadTrack(track, true, true);
  };

  play = (): void => {
    if (typeof window === "undefined") return;
    this.ensureClient();
    if (this.tracks.length === 0) return;

    if (this.currentId === null) {
      this.ensureGraph();
      this.loadTrack(this.tracks[0], true, false);
      return;
    }

    const track = this.tracks.find((entry) => entry.id === this.currentId);
    if (!track) return;

    this.ensureGraph();
    const audio = this.audio;
    if (!audio) return;

    if (audio.getAttribute("src") !== track.url) {
      this.loadTrack(track, true, false);
      return;
    }

    if (audio.ended) {
      try {
        audio.currentTime = 0;
      } catch {
        // Ignore seek failures on unloaded media.
      }
      this.currentTime = 0;
    }
    this.playElement();
  };

  pause = (): void => {
    if (typeof window === "undefined") return;
    const audio = this.audio;
    if (!audio) return;
    if (this.status === "playing") {
      this.status = "paused";
    }
    try {
      audio.pause();
    } catch {
      // Ignore pause failures.
    }
    this.emit();
    this.ensureDecayLoop();
  };

  togglePlay = (): void => {
    if (this.status === "playing") {
      this.pause();
    } else {
      this.play();
    }
  };

  stop = (): void => {
    if (typeof window === "undefined") return;
    const audio = this.audio;
    this.status = "idle";
    this.currentTime = 0;
    if (audio) {
      this.detaching = true;
      try {
        audio.pause();
        audio.currentTime = 0;
      } catch {
        // Ignore stop failures on unloaded media.
      }
      this.detaching = false;
    }
    this.emit();
    this.ensureDecayLoop();
  };

  next = (): void => {
    if (typeof window === "undefined") return;
    if (this.tracks.length === 0) return;
    this.ensureClient();
    const wasPlaying = this.status === "playing";
    const nextId = this.chooseNext(true, true);
    if (!nextId) return;
    this.goToTrack(nextId, wasPlaying);
  };

  prev = (): void => {
    if (typeof window === "undefined") return;
    if (this.tracks.length === 0) return;
    this.ensureClient();
    const ids = this.tracks.map((track) => track.id);
    const decision = pickPrev(ids, this.currentId, this.playHistory, this.position);

    if (decision.kind === "restart") {
      this.seek(0);
      return;
    }

    const targetId = decision.id;
    if (targetId === this.currentId) {
      this.seek(0);
      return;
    }

    const wasPlaying = this.status === "playing";
    const historyIndex = this.playHistory.lastIndexOf(targetId);
    if (historyIndex >= 0) {
      this.playHistory = this.playHistory.slice(0, historyIndex);
    }
    this.goToTrack(targetId, wasPlaying);
  };

  seek = (seconds: number): void => {
    if (typeof window === "undefined") return;
    if (!Number.isFinite(seconds)) return;
    const audio = this.audio;
    if (!audio || this.currentId === null) return;
    const mediaDuration =
      typeof audio.duration === "number" && Number.isFinite(audio.duration) && audio.duration > 0
        ? audio.duration
        : this.duration;
    let target = Math.max(0, seconds);
    if (mediaDuration > 0) target = Math.min(mediaDuration, target);
    try {
      audio.currentTime = target;
    } catch {
      return;
    }
    this.currentTime = target;
    this.emit();
  };

  setVolume = (volume: number): void => {
    if (typeof window === "undefined" || !Number.isFinite(volume)) return;
    this.ensureClient();
    this.volume = clampVolume(volume);
    this.applyVolume();
    this.savePrefs();
    this.emit();
  };

  setMuted = (muted: boolean): void => {
    if (typeof window === "undefined") return;
    this.ensureClient();
    this.muted = muted;
    this.applyVolume();
    this.savePrefs();
    this.emit();
  };

  toggleMute = (): void => {
    if (typeof window === "undefined") return;
    this.ensureClient();
    this.setMuted(!this.muted);
  };

  setShuffle = (on: boolean): void => {
    if (typeof window === "undefined") return;
    this.ensureClient();
    this.shuffle = on;
    if (on) {
      this.resetShuffleBag();
    } else {
      this.shuffleBag = null;
    }
    this.savePrefs();
    this.emit();
  };

  toggleShuffle = (): void => {
    if (typeof window === "undefined") return;
    this.ensureClient();
    this.setShuffle(!this.shuffle);
  };

  setRepeat = (mode: RepeatMode): void => {
    if (typeof window === "undefined" || !isRepeatMode(mode)) return;
    this.ensureClient();
    this.repeat = mode;
    this.savePrefs();
    this.emit();
  };

  cycleRepeat = (): void => {
    if (typeof window === "undefined") return;
    this.ensureClient();
    const nextMode: RepeatMode =
      this.repeat === "off" ? "all" : this.repeat === "all" ? "one" : "off";
    this.setRepeat(nextMode);
  };

  // ---------------------------------------------------------------------------
  // Internal helpers

  private ensureClient(): void {
    if (typeof window === "undefined") return;
    if (!this.prefsLoaded) this.loadPrefs();
  }

  private loadPrefs(): void {
    this.prefsLoaded = true;
    if (typeof window === "undefined") return;
    try {
      const raw = window.localStorage.getItem(PREFS_KEY);
      if (!raw) return;
      const parsed: unknown = JSON.parse(raw);
      if (!parsed || typeof parsed !== "object") return;
      const data = parsed as StoredPrefs;
      if (typeof data.volume === "number" && Number.isFinite(data.volume)) {
        this.volume = clampVolume(data.volume);
      }
      if (typeof data.muted === "boolean") this.muted = data.muted;
      if (typeof data.shuffle === "boolean") this.shuffle = data.shuffle;
      if (isRepeatMode(data.repeat)) this.repeat = data.repeat;
      if (this.shuffle) this.resetShuffleBag();
      this.applyVolume();
    } catch {
      // Storage can be unavailable (private mode, quota); keep defaults.
    }
  }

  private savePrefs(): void {
    if (typeof window === "undefined") return;
    try {
      window.localStorage.setItem(
        PREFS_KEY,
        JSON.stringify({
          volume: this.volume,
          muted: this.muted,
          shuffle: this.shuffle,
          repeat: this.repeat,
        }),
      );
    } catch {
      // Ignore storage failures.
    }
  }

  private emit(): void {
    const prev = this.currentSnapshot;
    if (
      prev.tracks === this.tracks &&
      prev.currentId === this.currentId &&
      prev.status === this.status &&
      prev.currentTime === this.currentTime &&
      prev.duration === this.duration &&
      prev.volume === this.volume &&
      prev.muted === this.muted &&
      prev.shuffle === this.shuffle &&
      prev.repeat === this.repeat &&
      prev.error === this.error &&
      prev.webAudio === this.webAudio
    ) {
      return;
    }

    this.currentSnapshot = {
      tracks: this.tracks,
      currentId: this.currentId,
      status: this.status,
      currentTime: this.currentTime,
      duration: this.duration,
      volume: this.volume,
      muted: this.muted,
      shuffle: this.shuffle,
      repeat: this.repeat,
      error: this.error,
      webAudio: this.webAudio,
    };

    for (const listener of Array.from(this.listeners)) {
      listener();
    }
  }

  private ensureAudio(): HTMLAudioElement | null {
    if (this.audio) return this.audio;
    if (typeof window === "undefined") return null;

    const audio = new Audio();
    audio.preload = "metadata";
    audio.addEventListener("play", this.handlePlay);
    audio.addEventListener("pause", this.handlePause);
    audio.addEventListener("timeupdate", this.handleTimeUpdate);
    audio.addEventListener("durationchange", this.handleDuration);
    audio.addEventListener("loadedmetadata", this.handleDuration);
    audio.addEventListener("ended", this.handleEnded);
    audio.addEventListener("error", this.handleError);
    this.audio = audio;
    this.applyVolume();
    return audio;
  }

  private ensureGraph(): void {
    const audio = this.ensureAudio();
    if (!audio) return;

    if (this.graphAttempted) {
      const existing = this.ctx;
      if (existing && existing.state !== "running") {
        void existing.resume().catch(() => {});
      }
      return;
    }

    // Mark attempted up front: the element may only ever be attached to one
    // MediaElementSource, and failures permanently fall back to element volume.
    this.graphAttempted = true;

    const AudioCtor =
      typeof window.AudioContext === "function"
        ? window.AudioContext
        : (window as unknown as { webkitAudioContext?: typeof AudioContext })
            .webkitAudioContext;

    if (!AudioCtor) {
      this.failGraph();
      return;
    }

    let ctx: AudioContext | null = null;
    let source: MediaElementAudioSourceNode | null = null;
    let analyser: AnalyserNode | null = null;
    let gain: GainNode | null = null;

    try {
      ctx = new AudioCtor();
      if (ctx.state !== "running") {
        void ctx.resume().catch(() => {});
      }
      analyser = ctx.createAnalyser();
      analyser.fftSize = 2048;
      analyser.smoothingTimeConstant = 0.75;
      analyser.minDecibels = -85;
      analyser.maxDecibels = -20;
      gain = ctx.createGain();
      source = ctx.createMediaElementSource(audio);
      source.connect(analyser);
      analyser.connect(gain);
      gain.connect(ctx.destination);

      this.ctx = ctx;
      this.sourceNode = source;
      this.analyser = analyser;
      this.gainNode = gain;
      this.freqData = new Uint8Array(analyser.frequencyBinCount);
      this.webAudio = true;
      this.applyVolume();
      this.emit();
    } catch {
      try {
        source?.disconnect();
        analyser?.disconnect();
        gain?.disconnect();
      } catch {
        // Best-effort cleanup.
      }
      if (ctx) {
        try {
          void ctx.close().catch(() => {});
        } catch {
          // Ignore close failures.
        }
      }
      this.failGraph();
    }
  }

  private failGraph(): void {
    this.ctx = null;
    this.sourceNode = null;
    this.analyser = null;
    this.gainNode = null;
    this.freqData = null;
    this.webAudio = false;
    this.graphAttempted = true;
    this.applyVolume();
    this.emit();
  }

  private applyVolume(): void {
    const audio = this.audio;
    if (this.gainNode && this.webAudio) {
      try {
        this.gainNode.gain.value = this.muted ? 0 : this.volume;
      } catch {
        // Ignore gain failures.
      }
      if (audio) {
        try {
          audio.volume = 1;
          audio.muted = false;
        } catch {
          // Ignore element volume failures.
        }
      }
      return;
    }
    if (audio) {
      try {
        audio.volume = this.volume;
        audio.muted = this.muted;
      } catch {
        // Element volume can be read-only on iOS; ignore.
      }
    }
  }

  private playElement(): void {
    const audio = this.audio;
    if (!audio) return;
    const startedId = this.currentId;
    this.status = "playing";
    this.emit();
    this.startAnalysisLoop();

    let result: Promise<void> | undefined;
    try {
      result = audio.play();
    } catch (err) {
      this.handlePlayRejection(err, startedId);
      return;
    }
    if (result && typeof result.catch === "function") {
      result.catch((err: unknown) => {
        this.handlePlayRejection(err, startedId);
      });
    }
  }

  private handlePlayRejection(err: unknown, startedId: string | null): void {
    const name =
      typeof err === "object" && err !== null && "name" in err
        ? String((err as { name?: unknown }).name)
        : "";
    if (name === "AbortError") return;
    if (name !== "NotAllowedError") return;
    if (this.currentId !== startedId) return;
    if (this.status !== "playing") return;

    this.status = "idle";
    this.errorSeq += 1;
    this.error = {
      seq: this.errorSeq,
      trackId: this.currentId,
      message: "Playback was blocked — click Play",
    };
    this.emit();
    this.ensureDecayLoop();
  }

  private loadTrack(track: Track, shouldPlay: boolean, recordHistory: boolean): void {
    const audio = this.ensureAudio();
    if (!audio) return;

    const previousId = this.currentId;
    if (recordHistory && previousId !== null && previousId !== track.id) {
      this.playHistory.push(previousId);
    }

    this.currentId = track.id;
    this.currentTime = 0;
    this.duration = track.duration ?? 0;
    this.failedIds.delete(track.id);
    if (this.shuffleBag) {
      this.shuffleBag = this.shuffleBag.filter((id) => id !== track.id);
    }

    try {
      audio.src = track.url;
      audio.load();
    } catch {
      // Loading failures surface through the element's error event.
    }

    if (shouldPlay) {
      this.emit();
      this.playElement();
    } else {
      this.emit();
    }
  }

  private detachSource(): void {
    const audio = this.audio;
    if (!audio) return;
    this.detaching = true;
    try {
      audio.pause();
      audio.removeAttribute("src");
      audio.load();
    } catch {
      // Best-effort detach.
    }
    this.detaching = false;
  }

  private goToTrack(id: string, shouldPlay: boolean): void {
    const track = this.tracks.find((entry) => entry.id === id);
    if (!track) return;
    if (id === this.currentId) {
      const audio = this.audio;
      if (shouldPlay) {
        if (audio && audio.ended) {
          try {
            audio.currentTime = 0;
          } catch {
            // Ignore seek failures.
          }
          this.currentTime = 0;
        }
        this.playElement();
      } else {
        this.seek(0);
      }
      return;
    }
    if (shouldPlay) {
      this.ensureGraph();
      this.loadTrack(track, true, true);
    } else {
      // Switch selection without loading/playing; play() will attach the src.
      const previousId = this.currentId;
      if (previousId !== null && previousId !== id) this.playHistory.push(previousId);
      const audio = this.audio;
      if (audio && audio.getAttribute("src")) this.detachSource();
      this.currentId = id;
      this.currentTime = 0;
      this.duration = track.duration ?? 0;
      if (this.shuffleBag) {
        this.shuffleBag = this.shuffleBag.filter((entry) => entry !== id);
      }
      this.emit();
    }
  }

  private ensureShuffleBag(): void {
    if (this.shuffleBag === null) {
      const ids = this.tracks
        .map((track) => track.id)
        .filter((id) => id !== this.currentId);
      this.shuffleBag = shuffleIds(ids);
    }
  }

  private resetShuffleBag(): void {
    const ids = this.tracks.map((track) => track.id).filter((id) => id !== this.currentId);
    this.shuffleBag = shuffleIds(ids);
  }

  /**
   * Choose the next id for sequencing. Automatic calls skip failed tracks;
   * manual `next()` may retry them.
   */
  private chooseNext(manual: boolean, wrap: boolean): string | null {
    const allIds = this.tracks.map((track) => track.id);
    const ids = manual ? allIds : allIds.filter((id) => !this.failedIds.has(id));
    if (ids.length === 0) return null;

    const effectiveWrap = wrap || this.repeat === "all";
    if (!this.shuffle) {
      return pickNext(ids, this.currentId, null, this.repeat, effectiveWrap);
    }

    this.ensureShuffleBag();
    let bag = (this.shuffleBag ?? []).filter((id) => ids.includes(id));
    if (bag.length === 0 && effectiveWrap) {
      const remaining = ids.filter((id) => id !== this.currentId);
      bag = shuffleIds(remaining.length > 0 ? remaining : ids);
    }
    const nextId = pickNext(ids, this.currentId, bag, this.repeat, effectiveWrap);
    if (nextId !== null) {
      bag = bag.filter((id) => id !== nextId);
    }
    this.shuffleBag = bag;
    return nextId;
  }

  private findNextPlayable(currentId: string): string | null {
    const ids = this.tracks.map((track) => track.id);
    if (ids.length === 0) return null;
    const base = ids.indexOf(currentId);
    for (let step = 1; step <= ids.length; step += 1) {
      const position = base >= 0 ? (base + step) % ids.length : step - 1;
      const id = ids[position];
      if (id !== currentId && !this.failedIds.has(id)) return id;
    }
    return null;
  }

  private updateTrackDuration(id: string, seconds: number): void {
    if (typeof seconds !== "number" || !Number.isFinite(seconds) || seconds <= 0) return;
    const index = this.tracks.findIndex((track) => track.id === id);
    if (index < 0) return;
    if (this.tracks[index].duration === seconds) return;
    const nextTracks = this.tracks.slice();
    nextTracks[index] = { ...this.tracks[index], duration: seconds };
    this.tracks = nextTracks;
    if (this.currentId === id) this.duration = seconds;
    this.emit();
  }

  private updateTrackMetadata(id: string, tags: TrackTags): void {
    const index = this.tracks.findIndex((track) => track.id === id);
    if (index < 0) return; // Track was removed/cleared while tags were parsing.
    const track = this.tracks[index];
    const clean = (value: string | undefined): string | null => {
      if (typeof value !== "string") return null;
      const trimmed = value.trim();
      return trimmed.length > 0 ? trimmed : null;
    };
    const title = clean(tags.title) ?? track.title;
    const artist = clean(tags.artist) ?? track.artist;
    const album = clean(tags.album) ?? track.album;
    const year = clean(tags.year) ?? track.year;
    const genre = clean(tags.genre) ?? track.genre;
    if (
      title === track.title &&
      artist === track.artist &&
      album === track.album &&
      year === track.year &&
      genre === track.genre
    ) {
      return;
    }
    const nextTracks = this.tracks.slice();
    nextTracks[index] = { ...track, title, artist, album, year, genre };
    this.tracks = nextTracks;
    this.emit();
  }

  // ---------------------------------------------------------------------------
  // Element events

  private handlePlay = (): void => {
    if (this.detaching) return;
    this.status = "playing";
    this.emit();
    this.startAnalysisLoop();
  };

  private handlePause = (): void => {
    if (this.detaching) return;
    const audio = this.audio;
    if (!audio) return;
    if (this.status !== "playing") return;
    if (audio.ended) return;
    // Ignore stale pause events from a source switch if playback is already running.
    if (!audio.paused) return;
    this.status = "paused";
    this.emit();
    this.ensureDecayLoop();
  };

  private handleTimeUpdate = (): void => {
    if (this.detaching) return;
    const audio = this.audio;
    if (!audio || this.currentId === null) return;
    const time = audio.currentTime;
    if (typeof time !== "number" || !Number.isFinite(time)) return;
    if (time === this.currentTime) return;
    this.currentTime = time;
    this.emit();
  };

  private handleDuration = (): void => {
    if (this.detaching) return;
    const audio = this.audio;
    if (!audio || this.currentId === null) return;
    const value = audio.duration;
    if (typeof value !== "number" || !Number.isFinite(value) || value <= 0) return;
    this.duration = value;
    this.updateTrackDuration(this.currentId, value);
    this.emit();
  };

  private handleEnded = (): void => {
    if (this.detaching) return;
    const currentId = this.currentId;
    if (currentId === null) return;

    if (this.repeat === "one") {
      this.replayCurrent();
      return;
    }

    const nextId = this.chooseNext(false, false);
    if (nextId !== null) {
      if (nextId === currentId) {
        this.replayCurrent();
      } else {
        const track = this.tracks.find((entry) => entry.id === nextId);
        if (track) {
          this.loadTrack(track, true, true);
          return;
        }
        this.finishAtEnd();
      }
      return;
    }

    this.finishAtEnd();
  };

  private replayCurrent(): void {
    const audio = this.audio;
    if (audio) {
      try {
        audio.currentTime = 0;
      } catch {
        // Ignore seek failures.
      }
    }
    this.currentTime = 0;
    this.playElement();
  }

  private finishAtEnd(): void {
    const audio = this.audio;
    if (audio) {
      try {
        audio.currentTime = 0;
      } catch {
        // Ignore seek failures.
      }
    }
    this.currentTime = 0;
    this.status = "idle";
    this.emit();
    this.ensureDecayLoop();
  }

  private handleError = (): void => {
    if (this.detaching) return;
    const audio = this.audio;
    if (!audio || this.currentId === null) return;
    if (!audio.getAttribute("src")) return;
    const mediaError = audio.error;
    if (!mediaError) return;

    const track = this.tracks.find((entry) => entry.id === this.currentId);
    if (!track) return;

    const reason =
      mediaError.code === 3
        ? "can't be decoded"
        : mediaError.code === 4
          ? "format not supported"
          : "playback failed";

    this.failedIds.add(track.id);
    this.errorSeq += 1;
    this.error = {
      seq: this.errorSeq,
      trackId: track.id,
      message: `Can't play ${track.file.name}: ${reason}`,
    };
    this.emit();

    const nextId = this.findNextPlayable(track.id);
    if (nextId !== null) {
      const nextTrack = this.tracks.find((entry) => entry.id === nextId);
      if (nextTrack) {
        this.ensureGraph();
        this.loadTrack(nextTrack, true, true);
        return;
      }
    }

    if (audio) {
      try {
        audio.pause();
        audio.currentTime = 0;
      } catch {
        // Ignore stop failures.
      }
    }
    this.currentTime = 0;
    this.status = "idle";
    this.emit();
    this.ensureDecayLoop();
  };

  // ---------------------------------------------------------------------------
  // Analysis loop

  private startAnalysisLoop(): void {
    if (typeof window === "undefined") return;
    if (!this.analyser || !this.freqData) return;
    if (this.rafId !== null) return;
    this.rafId = window.requestAnimationFrame(this.tick);
  }

  private ensureDecayLoop(): void {
    if (typeof window === "undefined") return;
    if (!this.analyser || !this.freqData) return;
    if (this.rafId !== null) return;
    if (!this.hasEnergy(this.analysisState.frame)) return;
    this.rafId = window.requestAnimationFrame(this.tick);
  }

  private hasEnergy(frame: AudioAnalysisFrame): boolean {
    if (
      frame.level > ANALYSIS_SILENCE_THRESHOLD ||
      frame.bass > ANALYSIS_SILENCE_THRESHOLD ||
      frame.mid > ANALYSIS_SILENCE_THRESHOLD ||
      frame.treble > ANALYSIS_SILENCE_THRESHOLD ||
      frame.beat > ANALYSIS_SILENCE_THRESHOLD
    ) {
      return true;
    }
    for (let i = 0; i < frame.spectrum.length; i += 1) {
      if (frame.spectrum[i] > ANALYSIS_SILENCE_THRESHOLD) return true;
    }
    return false;
  }

  private notifyAnalysis(frame: AudioAnalysisFrame): void {
    for (const listener of Array.from(this.analysisListeners)) {
      try {
        listener(frame);
      } catch {
        // Listener errors must not stop the analysis loop.
      }
    }
  }

  private tick = (timestamp: number): void => {
    this.rafId = null;
    if (typeof window === "undefined") return;
    const analyser = this.analyser;
    const freq = this.freqData;
    if (!analyser || !freq) return;

    if (this.status === "playing") {
      try {
        analyser.getByteFrequencyData(freq);
      } catch {
        return;
      }
      const sampleRate = this.ctx?.sampleRate ?? 48000;
      const frame = computeFrame(
        this.analysisState,
        freq,
        sampleRate,
        analyser.fftSize,
        timestamp / 1000,
      );
      this.lastTickTimestamp = timestamp;
      this.notifyAnalysis(frame);
      if (this.status === "playing" || this.hasEnergy(frame)) {
        this.rafId = window.requestAnimationFrame(this.tick);
      }
      return;
    }

    const previous = this.lastTickTimestamp;
    const dt =
      previous === null ? 0 : Math.min(0.1, Math.max(0, (timestamp - previous) / 1000));
    this.lastTickTimestamp = timestamp;
    const frame = decayFrame(this.analysisState, dt);
    if (!this.hasEnergy(frame)) {
      resetFrame(this.analysisState);
      this.notifyAnalysis(this.analysisState.frame);
      this.analysisState = createAnalysisState();
      this.lastTickTimestamp = null;
      return;
    }
    this.notifyAnalysis(frame);
    if (this.isPlaying() || this.hasEnergy(frame)) {
      this.rafId = window.requestAnimationFrame(this.tick);
    }
  };

  private isPlaying(): boolean {
    return this.status === "playing";
  }
}

let instance: AudioEngine | null = null;

export function getAudioEngine(): AudioEngine {
  if (!instance) {
    instance = new AudioEngineImpl();
  }
  return instance;
}
