import { test } from "node:test";
import assert from "node:assert/strict";
import { OidcStateService } from "../../src/auth/oidc-state.service.js";

test("creates and consumes authorization state", () => {
  const service = new OidcStateService();

  const token = service.create("state-a", "verifier-a");

  assert.match(token, /^[a-f0-9]{64}$/);

  assert.equal(service.consume("state-a", token), "verifier-a");
});

test("rejects unknown state", () => {
  const service = new OidcStateService();

  assert.equal(service.consume("unknown", "a".repeat(64)), null);
});

test("rejects incorrect browser token", () => {
  const service = new OidcStateService();

  const token = service.create("state-a", "verifier-a");

  assert.equal(service.consume("state-a", "invalid-token"), null);

  assert.equal(service.consume("state-a", token), "verifier-a");
});

test("rejects authorization state replay", () => {
  const service = new OidcStateService();

  const token = service.create("state-a", "verifier-a");

  assert.equal(service.consume("state-a", token), "verifier-a");

  assert.equal(service.consume("state-a", token), null);
});

test("isolates browser authorization transactions", () => {
  const service = new OidcStateService();

  const tokenA = service.create("state-a", "verifier-a");
  const tokenB = service.create("state-b", "verifier-b");

  assert.notEqual(tokenA, tokenB);

  assert.equal(service.consume("state-a", tokenB), null);
  assert.equal(service.consume("state-b", tokenA), null);

  assert.equal(service.consume("state-a", tokenA), "verifier-a");

  assert.equal(service.consume("state-b", tokenB), "verifier-b");
});

test("rejects expired authorization state", (t) => {
  const service = new OidcStateService();

  const now = Date.now();

  const token = service.create("state-a", "verifier-a");

  t.mock.method(Date, "now", () => now + 300_001);

  assert.equal(service.consume("state-a", token), null);
});

test("rejects duplicate authorization state", () => {
  const service = new OidcStateService();

  service.create("state-a", "verifier-a");

  assert.throws(
    () => service.create("state-a", "verifier-b"),
    /Duplicate authorization state/,
  );
});
