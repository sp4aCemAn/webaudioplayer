import test from "node:test";
import assert from "node:assert/strict";

import { pickNext, pickPrev } from "./sequencer.ts";

const ids = ["a", "b", "c"] as const;

test("pickNext walks linearly and stops at the end when repeat is off", () => {
  assert.equal(pickNext(ids, "a", null, "off", false), "b");
  assert.equal(pickNext(ids, "b", null, "off", false), "c");
  assert.equal(pickNext(ids, "c", null, "off", false), null);
  assert.equal(pickNext([], null, null, "off", false), null);
  assert.equal(pickNext(ids, null, null, "off", false), "a");
});

test("pickNext wraps linearly on manual next or repeat all", () => {
  assert.equal(pickNext(ids, "c", null, "off", true), "a");
  assert.equal(pickNext(ids, "c", null, "all", false), "a");
  assert.equal(pickNext(ids, "c", null, "one", false), null);
  assert.equal(pickNext(ids, "c", null, "one", true), "a");
});

test("pickNext shuffle consumes the bag without repeats until exhausted", () => {
  let current = "a";
  let bag: string[] = ["c", "b"];
  const played: string[] = [];
  for (;;) {
    const next = pickNext(ids, current, bag, "off", false);
    if (next === null) break;
    played.push(next);
    bag = bag.filter((id) => id !== next);
    current = next;
  }
  assert.deepEqual(played, ["c", "b"]);
  assert.equal(new Set(played).size, played.length);
  assert.equal(played.includes("a"), false);
});

test("pickNext shuffle ends when bag is empty unless repeat all or wrap", () => {
  assert.equal(pickNext(ids, "c", [], "off", false), null);
  assert.equal(pickNext(ids, "c", [], "all", false), "a");
  assert.equal(pickNext(ids, "a", [], "all", false), "b");
  assert.equal(pickNext(ids, "c", [], "off", true), "a");
  assert.equal(pickNext(["a"], "a", [], "all", false), "a");
});

test("pickPrev restarts past three seconds regardless of history", () => {
  assert.deepEqual(pickPrev(ids, "b", ["a"], 4), { kind: "restart" });
  assert.deepEqual(pickPrev(ids, "b", ["a"], 3.01), { kind: "restart" });
});

test("pickPrev walks play history, falling back to previous index", () => {
  assert.deepEqual(pickPrev(ids, "c", ["a", "b"], 1), { kind: "id", id: "b" });
  assert.deepEqual(pickPrev(ids, "c", ["a", "c"], 1), { kind: "id", id: "a" });
  assert.deepEqual(pickPrev(ids, "b", [], 1), { kind: "id", id: "a" });
  assert.deepEqual(pickPrev(ids, "a", [], 1), { kind: "id", id: "c" });
  assert.deepEqual(pickPrev(ids, "b", ["missing"], 1), { kind: "id", id: "a" });
  assert.deepEqual(pickPrev([], "a", [], 0), { kind: "restart" });
});
