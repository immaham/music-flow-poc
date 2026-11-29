import test from "node:test";
import assert from "node:assert/strict";
import { generateKeyPair, exportJWK, SignJWT } from "jose";
import { TelegramOidcService } from "../../src/auth/telegram-oidc.service.js";

const issuer = "https://oauth.telegram.org";
const clientId = "123456";
const redirectUri = "https://example.com/api/auth/browser/callback";

test("Telegram OIDC token verification", async (t) => {
  const { publicKey, privateKey } = await generateKeyPair("RS256");
  const other = await generateKeyPair("RS256");
  const jwk = {
    ...(await exportJWK(publicKey)),
    kid: "test-key",
    alg: "RS256",
    use: "sig",
  };
  let token = "";
  let tokenStatus = 200;
  t.mock.method(globalThis, "fetch", async (input: RequestInfo | URL) => {
    const url = String(input);
    if (url === `${issuer}/token`) {
      return new Response(JSON.stringify({ id_token: token }), {
        status: tokenStatus,
        headers: { "Content-Type": "application/json" },
      });
    }
    if (url === `${issuer}/.well-known/jwks.json`) {
      return new Response(JSON.stringify({ keys: [jwk] }), {
        headers: { "Content-Type": "application/json" },
      });
    }
    throw new Error("Unexpected external request");
  });
  const service = new TelegramOidcService({
    clientId,
    clientSecret: "test-secret",
    redirectUri,
  });
  async function sign(
    overrides: Record<string, unknown> = {},
    key = privateKey,
  ) {
    const now = Math.floor(Date.now() / 1000);
    return new SignJWT({
      iss: issuer,
      aud: clientId,
      sub: "test-subject",
      iat: now,
      exp: now + 300,
      id: 111,
      given_name: "Test User",
      ...overrides,
    })
      .setProtectedHeader({ alg: "RS256", kid: "test-key" })
      .sign(key);
  }
  const exchange = () => service.exchangeCode("test-code", "test-verifier");
  await t.test("accepts numeric user ID", async () => {
    token = await sign();
    assert.deepEqual(await exchange(), { id: 111, firstName: "Test User" });
  });
  await t.test("normalizes string user ID", async () => {
    token = await sign({ id: "111" });
    assert.equal((await exchange()).id, 111);
  });
  await t.test("rejects invalid user IDs", async () => {
    for (const id of [
      0,
      -1,
      1.5,
      "0",
      "-1",
      "1.5",
      "1e3",
      " 111",
      "0111",
      "9007199254740992",
      null,
      true,
    ]) {
      token = await sign({ id });
      await assert.rejects(exchange, /Invalid Telegram user ID/);
    }
  });
  await t.test("rejects missing ID claim", async () => {
    token = await sign({ id: undefined });
    await assert.rejects(exchange);
  });
  await t.test("rejects incorrect signature", async () => {
    token = await sign({}, other.privateKey);
    await assert.rejects(exchange, {
      code: "ERR_JWS_SIGNATURE_VERIFICATION_FAILED",
    });
  });
  await t.test("rejects incorrect issuer", async () => {
    token = await sign({ iss: "https://example.com" });
    await assert.rejects(exchange, { code: "ERR_JWT_CLAIM_VALIDATION_FAILED" });
  });
  await t.test("rejects incorrect audience", async () => {
    token = await sign({ aud: "other-client" });
    await assert.rejects(exchange, { code: "ERR_JWT_CLAIM_VALIDATION_FAILED" });
  });
  await t.test("rejects expired token", async () => {
    token = await sign({ exp: Math.floor(Date.now() / 1000) - 60 });
    await assert.rejects(exchange, { code: "ERR_JWT_EXPIRED" });
  });
  await t.test("rejects incorrect authorized party", async () => {
    token = await sign({ azp: "other-client" });
    await assert.rejects(exchange, /Invalid authorized party/);
  });
  await t.test(
    "rejects multiple audiences without authorized party",
    async () => {
      token = await sign({ aud: [clientId, "other-client"] });
      await assert.rejects(exchange, /Invalid authorized party/);
    },
  );
  await t.test("rejects failed token exchange", async () => {
    tokenStatus = 401;
    await assert.rejects(exchange, /Telegram token exchange failed: 401/);
  });
});
