import test from "node:test";
import assert from "node:assert/strict";

import { computeFrame, createAnalysisState, decayFrame, resetFrame } from "./analysis.ts";

const SAMPLE_RATE = 48000;
const FFT_SIZE = 2048;
const BIN_HZ = SAMPLE_RATE / FFT_SIZE; // 23.4375
const BIN_COUNT = FFT_SIZE / 2;

function silence(): Uint8Array {
  return new Uint8Array(BIN_COUNT);
}

function fillBins(target: Uint8Array, lowHz: number, highHz: number, value: number): void {
  const start = Math.ceil(lowHz / BIN_HZ);
  const end = Math.floor(highHz / BIN_HZ);
  for (let i = start; i <= end; i += 1) target[i] = value;
}

test("computeFrame reads bass, mid and treble from the right bins", () => {
  const bassFreq = silence();
  fillBins(bassFreq, 20, 250, 255);
  const bassState = createAnalysisState();
  const bassFrame = computeFrame(bassState, bassFreq, SAMPLE_RATE, FFT_SIZE, 0);
  assert.ok(Math.abs(bassFrame.bass - 1) < 1e-6);
  assert.equal(bassFrame.mid, 0);
  assert.equal(bassFrame.treble, 0);

  const midFreq = silence();
  fillBins(midFreq, 250, 2000, 100);
  const midState = createAnalysisState();
  const midFrame = computeFrame(midState, midFreq, SAMPLE_RATE, FFT_SIZE, 0);
  assert.equal(midFrame.bass, 0);
  const expectedMid = Math.min(1, (100 / 255) * 1.5);
  assert.ok(Math.abs(midFrame.mid - expectedMid) < 1e-6);

  const trebleFreq = silence();
  fillBins(trebleFreq, 2000, 12000, 60);
  const trebleState = createAnalysisState();
  const trebleFrame = computeFrame(trebleState, trebleFreq, SAMPLE_RATE, FFT_SIZE, 0);
  assert.equal(trebleFrame.bass, 0);
  assert.equal(trebleFrame.mid, 0);
  const expectedTreble = Math.min(1, (60 / 255) * 2.5);
  assert.ok(Math.abs(trebleFrame.treble - expectedTreble) < 1e-6);
});

test("computeFrame applies gains, clamps and the level weighting", () => {
  const loud = silence();
  loud.fill(255);
  const state = createAnalysisState();
  const frame = computeFrame(state, loud, SAMPLE_RATE, FFT_SIZE, 0);
  assert.equal(frame.bass, 1);
  assert.equal(frame.mid, 1);
  assert.equal(frame.treble, 1);
  assert.ok(Math.abs(frame.level - 1) < 1e-6);

  const midOnly = silence();
  fillBins(midOnly, 250, 2000, 255);
  const state2 = createAnalysisState();
  const frame2 = computeFrame(state2, midOnly, SAMPLE_RATE, FFT_SIZE, 0);
  assert.equal(frame2.mid, 1);
  assert.ok(Math.abs(frame2.level - 0.3) < 1e-6);
});

test("computeFrame envelopes have instant attack and 2/s release", () => {
  const state = createAnalysisState();
  const loud = silence();
  fillBins(loud, 20, 250, 255);
  const first = computeFrame(state, loud, SAMPLE_RATE, FFT_SIZE, 0);
  assert.ok(Math.abs(first.bass - 1) < 1e-6);

  const quiet = silence();
  const second = computeFrame(state, quiet, SAMPLE_RATE, FFT_SIZE, 0.25);
  assert.ok(Math.abs(second.bass - 0.5) < 1e-6);

  const third = computeFrame(state, quiet, SAMPLE_RATE, FFT_SIZE, 1.0);
  assert.ok(Math.abs(third.bass - 0) < 1e-6);
});

test("computeFrame beat triggers on a bass spike with 0.18 s refractory", () => {
  const state = createAnalysisState();
  const loud = silence();
  fillBins(loud, 20, 250, 255);

  const first = computeFrame(state, loud, SAMPLE_RATE, FFT_SIZE, 0);
  assert.equal(first.beat, 1);

  const tooSoon = computeFrame(state, loud, SAMPLE_RATE, FFT_SIZE, 0.05);
  assert.ok(tooSoon.beat < 1);
  assert.ok(Math.abs(tooSoon.beat - 0.8) < 1e-6);

  const later = computeFrame(state, loud, SAMPLE_RATE, FFT_SIZE, 0.2);
  assert.equal(later.beat, 1);
});

test("computeFrame beat does not trigger on low bass", () => {
  const state = createAnalysisState();
  const quiet = silence();
  fillBins(quiet, 20, 250, 51); // ~0.2 < 0.25 threshold
  const frame = computeFrame(state, quiet, SAMPLE_RATE, FFT_SIZE, 0);
  assert.equal(frame.beat, 0);
});

test("computeFrame produces 64 log-spaced spectrum bins in 0..1", () => {
  const state = createAnalysisState();
  const loud = silence();
  loud.fill(255);
  const frame = computeFrame(state, loud, SAMPLE_RATE, FFT_SIZE, 0);
  assert.equal(frame.spectrum.length, 64);
  for (let i = 0; i < frame.spectrum.length; i += 1) {
    assert.ok(frame.spectrum[i] >= 0 && frame.spectrum[i] <= 1);
  }
  const expectedFirst = Math.pow(0.7, 0.8);
  assert.ok(Math.abs(frame.spectrum[0] - expectedFirst) < 1e-5);
  assert.ok(Math.abs(frame.spectrum[63] - 1) < 1e-6);
  assert.ok(frame.spectrum[63] > frame.spectrum[0]);

  const second = computeFrame(state, silence(), SAMPLE_RATE, FFT_SIZE, 0.01);
  assert.equal(second.spectrum.length, 64);
  assert.equal(second.spectrum, frame.spectrum);
  assert.equal(second.spectrum[0], 0);
});

test("computeFrame spectrum cache adapts to sample rate", () => {
  const state = createAnalysisState();
  const freq = silence();
  const frame44 = computeFrame(state, freq, 44100, FFT_SIZE, 0);
  const frame48 = computeFrame(state, freq, 48000, FFT_SIZE, 0.1);
  assert.equal(frame44.spectrum.length, 64);
  assert.equal(frame48.spectrum.length, 64);
});

test("decayFrame multiplies all values by exp(-6*dt)", () => {
  const state = createAnalysisState();
  const loud = silence();
  loud.fill(255);
  const frame = computeFrame(state, loud, SAMPLE_RATE, FFT_SIZE, 0);
  const before = {
    level: frame.level,
    bass: frame.bass,
    mid: frame.mid,
    treble: frame.treble,
    spectrum: frame.spectrum[0],
  };
  const factor = Math.exp(-6 * 0.1);
  const decayed = decayFrame(state, 0.1);
  assert.equal(decayed, frame);
  assert.ok(Math.abs(decayed.level - before.level * factor) < 1e-6);
  assert.ok(Math.abs(decayed.bass - before.bass * factor) < 1e-6);
  assert.ok(Math.abs(decayed.mid - before.mid * factor) < 1e-6);
  assert.ok(Math.abs(decayed.treble - before.treble * factor) < 1e-6);
  assert.ok(Math.abs(decayed.spectrum[0] - before.spectrum * factor) < 1e-6);
});

test("resetFrame zeroes the reusable frame", () => {
  const state = createAnalysisState();
  const loud = silence();
  loud.fill(255);
  const frame = computeFrame(state, loud, SAMPLE_RATE, FFT_SIZE, 0);
  assert.equal(frame.beat, 1);
  resetFrame(state);
  assert.equal(frame.level, 0);
  assert.equal(frame.bass, 0);
  assert.equal(frame.mid, 0);
  assert.equal(frame.treble, 0);
  assert.equal(frame.beat, 0);
  assert.equal(frame.spectrum[0], 0);
});
