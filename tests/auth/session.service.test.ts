import test from "node:test";
import assert from "node:assert/strict";

import { SessionService } from "../../src/auth/session.service.js";

test("creates a valid session", () => {
  const service = new SessionService();

  const token = service.create(123);

  assert.match(token, /^[a-f0-9]{64}$/);
  assert.equal(service.validate(token), 123);
});

test("rejects unknown session token", () => {
  const service = new SessionService();

  assert.equal(service.validate("invalid-token"), null);
});

test("generates unique session tokens", () => {
  const service = new SessionService();

  const first = service.create(123);
  const second = service.create(123);

  assert.notEqual(first, second);
});

test("isolates sessions between users", () => {
  const service = new SessionService();

  const tokenA = service.create(111);
  const tokenB = service.create(222);

  assert.equal(service.validate(tokenA), 111);
  assert.equal(service.validate(tokenB), 222);
});

test("revokes an existing session", () => {
  const service = new SessionService();

  const token = service.create(123);

  service.revoke(token);

  assert.equal(service.validate(token), null);
});

test("rejects expired sessions", (t) => {
  t.mock.method(Date, "now", () => 1_000_000);

  const service = new SessionService();
  const token = service.create(123);

  t.mock.method(Date, "now", () => 1_000_000 + 24 * 60 * 60 * 1000 + 1);

  assert.equal(service.validate(token), null);
});

test("limits active sessions per user", () => {
  const service = new SessionService();

  const tokens = Array.from({ length: 6 }, () => service.create(123));

  assert.equal(service.validate(tokens[0]!), null);

  for (const token of tokens.slice(1)) {
    assert.equal(service.validate(token), 123);
  }
});

test("session eviction does not affect other users", () => {
  const service = new SessionService();

  const otherUserToken = service.create(222);

  for (let i = 0; i < 6; i++) {
    service.create(111);
  }

  assert.equal(service.validate(otherUserToken), 222);
});
