import test from "node:test";
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";

import { validateTelegramInitData } from "../../src/auth/telegram-auth.js";

const BOT_TOKEN = "test-bot-token";

const USER = {
  id: 123456789,
  first_name: "Test",
  username: "test_user",
};

function createInitData(
  authDate = Math.floor(Date.now() / 1000),
  user = USER,
): string {
  const params = new URLSearchParams({
    auth_date: String(authDate),
    user: JSON.stringify(user),
    query_id: "test-query",
  });

  params.sort();

  const dataCheckString = [...params.entries()]
    .map(([key, value]) => `${key}=${value}`)
    .join("\n");

  const secretKey = createHmac("sha256", "WebAppData")
    .update(BOT_TOKEN)
    .digest();

  const hash = createHmac("sha256", secretKey)
    .update(dataCheckString)
    .digest("hex");

  params.set("hash", hash);

  return params.toString();
}

test("accepts valid initData", () => {
  const result = validateTelegramInitData(createInitData(), BOT_TOKEN);

  assert.deepEqual(result, USER);
});

test("rejects tampered user data", () => {
  const params = new URLSearchParams(createInitData());

  params.set("user", JSON.stringify({ ...USER, id: 999999999 }));

  assert.equal(validateTelegramInitData(params.toString(), BOT_TOKEN), null);
});

test("rejects invalid hash", () => {
  const params = new URLSearchParams(createInitData());

  params.set("hash", "a".repeat(64));

  assert.equal(validateTelegramInitData(params.toString(), BOT_TOKEN), null);
});

test("rejects missing hash", () => {
  const params = new URLSearchParams(createInitData());

  params.delete("hash");

  assert.equal(validateTelegramInitData(params.toString(), BOT_TOKEN), null);
});

test("rejects expired initData", () => {
  const authDate = Math.floor(Date.now() / 1000) - 600;

  assert.equal(
    validateTelegramInitData(createInitData(authDate), BOT_TOKEN),
    null,
  );
});

test("rejects future auth_date", () => {
  const authDate = Math.floor(Date.now() / 1000) + 120;

  assert.equal(
    validateTelegramInitData(createInitData(authDate), BOT_TOKEN),
    null,
  );
});

test("rejects incorrect bot token", () => {
  assert.equal(validateTelegramInitData(createInitData(), "wrong-token"), null);
});

test("rejects duplicate parameters", () => {
  const params = new URLSearchParams(createInitData());

  params.append("user", JSON.stringify(USER));

  assert.equal(validateTelegramInitData(params.toString(), BOT_TOKEN), null);
});

test("rejects empty initData", () => {
  assert.equal(validateTelegramInitData("", BOT_TOKEN), null);
});

test("rejects invalid user ID", () => {
  const authDate = Math.floor(Date.now() / 1000);

  assert.equal(
    validateTelegramInitData(
      createInitData(authDate, { ...USER, id: -1 }),
      BOT_TOKEN,
    ),
    null,
  );
});
