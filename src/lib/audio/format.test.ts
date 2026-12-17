import test from "node:test";
import assert from "node:assert/strict";

import { formatTime } from "./format.ts";

test("formatTime formats zero and sub-hour values", () => {
  assert.equal(formatTime(0), "0:00");
  assert.equal(formatTime(59.9), "0:59");
  assert.equal(formatTime(201), "3:21");
});

test("formatTime formats hours above one hour", () => {
  assert.equal(formatTime(3600), "1:00:00");
  assert.equal(formatTime(3725), "1:02:05");
});

test("formatTime rejects negative and non-finite input", () => {
  assert.equal(formatTime(-1), "0:00");
  assert.equal(formatTime(-0.5), "0:00");
  assert.equal(formatTime(Number.NaN), "0:00");
  assert.equal(formatTime(Number.POSITIVE_INFINITY), "0:00");
  assert.equal(formatTime(Number.NEGATIVE_INFINITY), "0:00");
});
