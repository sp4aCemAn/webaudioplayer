/** Pure frequency-band and spectrum analysis helpers. No runtime imports. */

import type { AudioAnalysisFrame } from "./types";

const SPECTRUM_BINS = 64;
const SPECTRUM_MIN_HZ = 35;
const SPECTRUM_MAX_HZ = 16000;

const BASS_LOW_HZ = 20;
const BASS_HIGH_HZ = 250;
const MID_LOW_HZ = 250;
const MID_HIGH_HZ = 2000;
const TREBLE_LOW_HZ = 2000;
const TREBLE_HIGH_HZ = 12000;

const BASS_GAIN = 1.0;
const MID_GAIN = 1.5;
const TREBLE_GAIN = 2.5;

export interface AnalysisState {
  frame: AudioAnalysisFrame;
  /** Smoothed band envelopes. */
  bass: number;
  mid: number;
  treble: number;
  level: number;
  beat: number;
  /** Slow bass average used for beat detection. */
  avgBass: number;
  lastBeatTime: number;
  lastNow: number | null;
  bandBinHz: number;
  bandBinCount: number;
  /** Pairs of inclusive [startBin, endBin] per spectrum band. */
  bandRanges: Int32Array;
}

export function createAnalysisState(): AnalysisState {
  return {
    frame: {
      level: 0,
      bass: 0,
      mid: 0,
      treble: 0,
      beat: 0,
      spectrum: new Float32Array(SPECTRUM_BINS),
    },
    bass: 0,
    mid: 0,
    treble: 0,
    level: 0,
    beat: 0,
    avgBass: 0,
    lastBeatTime: Number.NEGATIVE_INFINITY,
    lastNow: null,
    bandBinHz: 0,
    bandBinCount: 0,
    bandRanges: new Int32Array(SPECTRUM_BINS * 2),
  };
}

function clamp01(value: number): number {
  if (!Number.isFinite(value)) return 0;
  if (value < 0) return 0;
  if (value > 1) return 1;
  return value;
}

function bandMean(freq: Uint8Array, startBin: number, endBin: number): number {
  const maxBin = freq.length - 1;
  const start = Math.max(0, Math.min(maxBin, startBin));
  const end = Math.max(start, Math.min(maxBin, endBin));
  let sum = 0;
  for (let i = start; i <= end; i += 1) sum += freq[i];
  const count = end - start + 1;
  return count > 0 ? sum / count / 255 : 0;
}

function rangeForBand(lowHz: number, highHz: number, binHz: number, binCount: number): [number, number] {
  const maxBin = binCount - 1;
  let start = Math.ceil(lowHz / binHz);
  let end = Math.floor(highHz / binHz);
  if (end < start) {
    // Band narrower than one FFT bin: use the nearest bin to the band center.
    start = Math.round((lowHz + highHz) / 2 / binHz);
    end = start;
  }
  start = Math.max(0, Math.min(maxBin, start));
  end = Math.max(start, Math.min(maxBin, end));
  return [start, end];
}

function ensureSpectrumRanges(state: AnalysisState, binHz: number, binCount: number): void {
  if (
    state.bandBinHz === binHz &&
    state.bandBinCount === binCount &&
    state.bandRanges.length === SPECTRUM_BINS * 2
  ) {
    return;
  }

  const ratio = SPECTRUM_MAX_HZ / SPECTRUM_MIN_HZ;
  for (let i = 0; i < SPECTRUM_BINS; i += 1) {
    const low = SPECTRUM_MIN_HZ * Math.pow(ratio, i / SPECTRUM_BINS);
    const high = SPECTRUM_MIN_HZ * Math.pow(ratio, (i + 1) / SPECTRUM_BINS);
    const [start, end] = rangeForBand(low, high, binHz, binCount);
    state.bandRanges[i * 2] = start;
    state.bandRanges[i * 2 + 1] = end;
  }
  state.bandBinHz = binHz;
  state.bandBinCount = binCount;
}

/**
 * Compute one analysis frame from byte frequency data, writing into
 * `state.frame` (its spectrum buffer is reused between calls).
 */
export function computeFrame(
  state: AnalysisState,
  freq: Uint8Array,
  sampleRate: number,
  fftSize: number,
  now: number,
): AudioAnalysisFrame {
  const binHz = sampleRate > 0 && fftSize > 0 ? sampleRate / fftSize : 1;
  const binCount = Math.min(freq.length, Math.max(1, Math.floor(fftSize / 2)));
  const dt = state.lastNow === null ? 0 : Math.max(0, now - state.lastNow);
  state.lastNow = now;

  const [bassStart, bassEnd] = rangeForBand(BASS_LOW_HZ, BASS_HIGH_HZ, binHz, binCount);
  const [midStart, midEnd] = rangeForBand(MID_LOW_HZ, MID_HIGH_HZ, binHz, binCount);
  const [trebleStart, trebleEnd] = rangeForBand(TREBLE_LOW_HZ, TREBLE_HIGH_HZ, binHz, binCount);

  const rawBass = clamp01(bandMean(freq, bassStart, bassEnd) * BASS_GAIN);
  const rawMid = clamp01(bandMean(freq, midStart, midEnd) * MID_GAIN);
  const rawTreble = clamp01(bandMean(freq, trebleStart, trebleEnd) * TREBLE_GAIN);

  // Instant attack, linear release at 2.0/s.
  state.bass = Math.max(rawBass, state.bass - dt * 2.0);
  state.mid = Math.max(rawMid, state.mid - dt * 2.0);
  state.treble = Math.max(rawTreble, state.treble - dt * 2.0);
  state.level = clamp01(0.5 * state.bass + 0.3 * state.mid + 0.2 * state.treble);

  // Beat detection against a slow bass average, 0.18 s refractory window.
  state.avgBass += (state.bass - state.avgBass) * dt * 1.5;
  const beatThreshold = state.avgBass * 1.3 + 0.08;
  if (
    state.bass > beatThreshold &&
    state.bass > 0.25 &&
    now - state.lastBeatTime > 0.18
  ) {
    state.beat = 1;
    state.lastBeatTime = now;
  } else {
    state.beat = Math.max(0, state.beat - dt * 4.0);
  }

  const spectrum = state.frame.spectrum;
  ensureSpectrumRanges(state, binHz, binCount);
  for (let i = 0; i < SPECTRUM_BINS; i += 1) {
    const start = state.bandRanges[i * 2];
    const end = state.bandRanges[i * 2 + 1];
    const mean = bandMean(freq, start, end);
    const tilt = 0.7 + 1.1 * (i / (SPECTRUM_BINS - 1));
    const v = clamp01(mean * tilt);
    spectrum[i] = Math.pow(v, 0.8);
  }

  const frame = state.frame;
  frame.level = state.level;
  frame.bass = state.bass;
  frame.mid = state.mid;
  frame.treble = state.treble;
  frame.beat = state.beat;
  return frame;
}

/** Exponentially decay every value (envelopes, beat and spectrum) by `exp(-6*dt)`. */
export function decayFrame(state: AnalysisState, dt: number): AudioAnalysisFrame {
  const factor = Math.exp(-6 * Math.max(0, dt));
  state.bass *= factor;
  state.mid *= factor;
  state.treble *= factor;
  state.level *= factor;
  state.beat *= factor;
  state.avgBass *= factor;
  const frame = state.frame;
  frame.level *= factor;
  frame.bass *= factor;
  frame.mid *= factor;
  frame.treble *= factor;
  frame.beat *= factor;
  const spectrum = frame.spectrum;
  for (let i = 0; i < spectrum.length; i += 1) spectrum[i] *= factor;
  // Next computeFrame starts with dt = 0 instead of using a stale timestamp.
  state.lastNow = null;
  return frame;
}

/** Zero the reusable frame (envelopes and spectrum) in place. */
export function resetFrame(state: AnalysisState): void {
  const frame = state.frame;
  frame.level = 0;
  frame.bass = 0;
  frame.mid = 0;
  frame.treble = 0;
  frame.beat = 0;
  frame.spectrum.fill(0);
  state.bass = 0;
  state.mid = 0;
  state.treble = 0;
  state.level = 0;
  state.beat = 0;
  state.avgBass = 0;
  state.lastBeatTime = Number.NEGATIVE_INFINITY;
  state.lastNow = null;
}
