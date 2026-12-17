import test from "node:test";
import assert from "node:assert/strict";

import {
  AUDIO_EXTENSIONS,
  classifyAudioFile,
  fileKey,
  parseTrackName,
} from "./files.ts";

function makeFile(name: string, type: string, content = "x", lastModified = 1700000000000): File {
  return new File([content], name, { type, lastModified });
}

const anyAudio = (mime: string): string => (mime.startsWith("audio/") ? "probably" : "");
const noFlac = (mime: string): string => (mime === "audio/mpeg" ? "probably" : "");

test("AUDIO_EXTENSIONS covers the documented allow-list", () => {
  const expected = ["mp3", "m4a", "aac", "ogg", "oga", "opus", "wav", "webm", "flac"];
  for (const ext of expected) assert.equal(AUDIO_EXTENSIONS.has(ext), true);
  assert.equal(AUDIO_EXTENSIONS.has("txt"), false);
});

test("classifyAudioFile accepts supported audio MIME types", () => {
  assert.deepEqual(classifyAudioFile(makeFile("song.mp3", "audio/mpeg"), anyAudio), { ok: true });
  assert.deepEqual(classifyAudioFile(makeFile("song", "audio/ogg"), anyAudio), { ok: true });
});

test("classifyAudioFile rejects unsupported audio MIME types", () => {
  assert.deepEqual(classifyAudioFile(makeFile("song.flac", "audio/flac"), noFlac), {
    ok: false,
    reason: "not supported by this browser",
  });
});

test("classifyAudioFile accepts allow-listed extensions when MIME is empty", () => {
  assert.deepEqual(classifyAudioFile(makeFile("song.MP3", ""), noFlac), { ok: true });
  assert.deepEqual(classifyAudioFile(makeFile("voice.opus", ""), noFlac), { ok: true });
  assert.deepEqual(classifyAudioFile(makeFile("song.mp3", "application/octet-stream"), noFlac), {
    ok: true,
  });
  assert.deepEqual(classifyAudioFile(makeFile("notes.bin", "application/octet-stream"), noFlac), {
    ok: false,
    reason: "not an audio file",
  });
});

test("classifyAudioFile rejects non-audio files", () => {
  assert.deepEqual(classifyAudioFile(makeFile("notes.txt", "text/plain"), anyAudio), {
    ok: false,
    reason: "not an audio file",
  });
  assert.deepEqual(classifyAudioFile(makeFile("notes.txt", ""), anyAudio), {
    ok: false,
    reason: "not an audio file",
  });
  assert.deepEqual(classifyAudioFile(makeFile("song.mp3", "text/plain"), anyAudio), {
    ok: false,
    reason: "not an audio file",
  });
});

test("parseTrackName parses artist and title", () => {
  assert.deepEqual(parseTrackName("Artist - Title.mp3"), { title: "Title", artist: "Artist" });
  assert.deepEqual(parseTrackName("Artist - 01 - Title"), { title: "Title", artist: "Artist" });
});

test("parseTrackName strips leading track numbers", () => {
  assert.deepEqual(parseTrackName("01 Song.mp3"), { title: "Song", artist: null });
  assert.deepEqual(parseTrackName("07. Song.flac"), { title: "Song", artist: null });
  assert.deepEqual(parseTrackName("12_Song.ogg"), { title: "Song", artist: null });
});

test("parseTrackName preserves names starting with digits and a hyphen", () => {
  assert.deepEqual(parseTrackName("7-3 - Song.mp3"), { title: "Song", artist: "7-3" });
  assert.deepEqual(parseTrackName("7-3.mp3"), { title: "7-3", artist: null });
  assert.deepEqual(parseTrackName("10-Feet - Untitled.mp3"), {
    title: "Untitled",
    artist: "10-Feet",
  });
  assert.deepEqual(parseTrackName("2-Pac - Changes.mp3"), {
    title: "Changes",
    artist: "2-Pac",
  });
});

test("parseTrackName handles no artist and missing extension", () => {
  assert.deepEqual(parseTrackName("Just A Song.mp3"), { title: "Just A Song", artist: null });
  assert.deepEqual(parseTrackName("Just A Song"), { title: "Just A Song", artist: null });
});

test("fileKey combines name, size and lastModified", () => {
  const a = makeFile("song.mp3", "audio/mpeg", "abc", 123);
  const b = makeFile("song.mp3", "audio/mpeg", "abcdef", 123);
  const c = makeFile("song.mp3", "audio/mpeg", "abc", 456);
  assert.equal(fileKey(a), "song.mp3|3|123");
  assert.notEqual(fileKey(a), fileKey(b));
  assert.notEqual(fileKey(a), fileKey(c));
});
