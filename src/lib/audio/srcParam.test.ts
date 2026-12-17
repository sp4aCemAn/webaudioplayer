import test from "node:test";
import assert from "node:assert/strict";

import {
  MAX_SRC_LENGTH,
  SRC_EXTENSIONS,
  SRC_HOSTS,
  validateSrcParam,
  type SrcValidation,
} from "./srcParam.ts";

function assertRejected(result: SrcValidation, expectedReason: string) {
  assert.equal(result.ok, false);
  if (result.ok) return;
  assert.equal(result.reason, expectedReason);
  assert.ok(result.reason.length > 0);
}

test("SRC constants are exposed", () => {
  assert.deepEqual(SRC_HOSTS, ["sp4aceman.com", "sp4aceman.github.io"]);
  assert.deepEqual(SRC_EXTENSIONS, [".mp3", ".m4a", ".ogg", ".wav", ".flac"]);
  assert.equal(MAX_SRC_LENGTH, 2048);
});

test("accepts a good https mp3 on each allowed host", () => {
  for (const host of SRC_HOSTS) {
    const result = validateSrcParam(`https://${host}/audio/track.mp3`);
    assert.equal(result.ok, true);
    if (result.ok) assert.equal(result.url, `https://${host}/audio/track.mp3`);
  }
  const withQuery = validateSrcParam("https://sp4aceman.com/audio/track.mp3?v=2");
  assert.equal(withQuery.ok, true);
  if (withQuery.ok) assert.equal(withQuery.url, "https://sp4aceman.com/audio/track.mp3?v=2");
});

test("accepts uppercase extension and host", () => {
  const upperExt = validateSrcParam("https://sp4aceman.com/audio/Track.MP3");
  assert.equal(upperExt.ok, true);
  if (upperExt.ok) assert.equal(upperExt.url, "https://sp4aceman.com/audio/Track.MP3");

  const upperHost = validateSrcParam("https://SP4ACEMAN.COM/audio/Track.FLAC");
  assert.equal(upperHost.ok, true);
  if (upperHost.ok) assert.equal(upperHost.url, "https://sp4aceman.com/audio/Track.FLAC");

  for (const ext of SRC_EXTENSIONS) {
    assert.equal(validateSrcParam(`https://sp4aceman.github.io/a/b${ext}`).ok, true);
  }
});

test("rejects http", () => {
  assertRejected(validateSrcParam("http://sp4aceman.com/audio/track.mp3"), "must be https");
});

test("rejects wrong host", () => {
  assertRejected(validateSrcParam("https://example.com/audio/track.mp3"), "host not allowed");
});

test("rejects subdomains of allowed hosts", () => {
  assertRejected(validateSrcParam("https://evil.sp4aceman.com/audio/track.mp3"), "host not allowed");
  assertRejected(
    validateSrcParam("https://evil.sp4aceman.github.io/audio/track.mp3"),
    "host not allowed",
  );
});

test("rejects credentials", () => {
  assertRejected(
    validateSrcParam("https://user:pass@sp4aceman.com/audio/track.mp3"),
    "credentials not allowed",
  );
  assertRejected(
    validateSrcParam("https://user@sp4aceman.com/audio/track.mp3"),
    "credentials not allowed",
  );
});

test("rejects explicit ports", () => {
  assertRejected(
    validateSrcParam("https://sp4aceman.com:8443/audio/track.mp3"),
    "explicit port not allowed",
  );
});

test("rejects invalid characters", () => {
  assertRejected(
    validateSrcParam("https://sp4aceman.com\\audio\\track.mp3"),
    "invalid characters",
  );
  assertRejected(
    validateSrcParam("https://sp4aceman.com/audio/my track.mp3"),
    "invalid characters",
  );
  assertRejected(
    validateSrcParam("https://sp4aceman.com/audio/track.mp3\n"),
    "invalid characters",
  );
  assertRejected(
    validateSrcParam("https://sp4aceman.com/audio/track\x00.mp3"),
    "invalid characters",
  );
  assertRejected(
    validateSrcParam("https://sp4aceman.com/audio/track\x7f.mp3"),
    "invalid characters",
  );
});

test("rejects malformed URLs", () => {
  assertRejected(validateSrcParam("not-a-url"), "not a URL");
  assertRejected(validateSrcParam("sp4aceman.com/audio/track.mp3"), "not a URL");
});

test("rejects missing or unsupported extensions", () => {
  assertRejected(validateSrcParam("https://sp4aceman.com/audio/track"), "extension not allowed");
  assertRejected(validateSrcParam("https://sp4aceman.com/audio/track.exe"), "extension not allowed");
  assertRejected(validateSrcParam("https://sp4aceman.com/audio/mp3"), "extension not allowed");
});

test("rejects null, undefined, and empty-ish input", () => {
  assertRejected(validateSrcParam(null), "no src");
  assertRejected(validateSrcParam(undefined), "no src");
  assertRejected(validateSrcParam(""), "no src");
  assertRejected(validateSrcParam("   "), "no src");
});

test("rejects strings longer than MAX_SRC_LENGTH", () => {
  const long = `https://sp4aceman.com/${"a".repeat(MAX_SRC_LENGTH)}.mp3`;
  assert.ok(long.length > MAX_SRC_LENGTH);
  assertRejected(validateSrcParam(long), "src too long");
});
