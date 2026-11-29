import test from "node:test";
import assert from "node:assert/strict";

import { ReplayService } from "../../src/auth/replay.service.js";

test("remembers authentication hash", () => {
  const service = new ReplayService();

  assert.equal(service.has("hash-a"), false);
  assert.equal(service.remember("hash-a"), true);
  assert.equal(service.has("hash-a"), true);
});

test("rejects duplicate authentication hash", () => {
  const service = new ReplayService();

  assert.equal(service.remember("hash-a"), true);
  assert.equal(service.remember("hash-a"), false);
});

test("isolates different authentication hashes", () => {
  const service = new ReplayService();

  service.remember("hash-a");

  assert.equal(service.has("hash-b"), false);
  assert.equal(service.remember("hash-b"), true);
});

test("removes expired authentication hashes", (t) => {
  t.mock.method(Date, "now", () => 1_000_000);

  const service = new ReplayService();

  service.remember("hash-a");

  t.mock.method(Date, "now", () => 1_000_000 + 6 * 60 * 1000 + 1);

  assert.equal(service.has("hash-a"), false);
  assert.equal(service.remember("hash-a"), true);
});
