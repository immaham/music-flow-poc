import { createHmac, timingSafeEqual } from "node:crypto";

const MAX_AUTH_AGE_SECONDS = 300;
const MAX_CLOCK_SKEW_SECONDS = 30;

export interface TelegramUser {
  id: number;
  first_name: string;
  last_name?: string;
  username?: string;
}

export function validateTelegramInitData(
  initData: string,
  botToken: string,
): TelegramUser | null {
  if (!initData || initData.length > 16_384) {
    return null;
  }

  const params = new URLSearchParams(initData);

  const keys = [...params.keys()];

  if (new Set(keys).size !== keys.length) {
    return null;
  }

  for (const [key, value] of params.entries()) {
    if (!/^[a-zA-Z0-9_]+$/.test(key)) {
      return null;
    }

    if (/[\r\n]/.test(value)) {
      return null;
    }
  }

  const hash = params.get("hash");

  if (!hash || !/^[a-fA-F0-9]{64}$/.test(hash)) {
    return null;
  }

  params.delete("hash");

  params.sort();

  const dataCheckString = [...params.entries()]
    .map(([key, value]) => `${key}=${value}`)
    .join("\n");

  const secretKey = createHmac("sha256", "WebAppData")
    .update(botToken)
    .digest();

  const calculatedHash = createHmac("sha256", secretKey)
    .update(dataCheckString)
    .digest();

  const receivedHash = Buffer.from(hash, "hex");

  if (!timingSafeEqual(calculatedHash, receivedHash)) {
    return null;
  }

  const authDate = Number(params.get("auth_date"));
  const now = Math.floor(Date.now() / 1000);

  if (
    !Number.isSafeInteger(authDate) ||
    authDate <= 0 ||
    now - authDate > MAX_AUTH_AGE_SECONDS ||
    authDate - now > MAX_CLOCK_SKEW_SECONDS
  ) {
    return null;
  }

  const rawUser = params.get("user");

  if (!rawUser) {
    return null;
  }

  try {
    const user = JSON.parse(rawUser) as TelegramUser;

    if (
      !user ||
      !Number.isSafeInteger(user.id) ||
      user.id <= 0 ||
      typeof user.first_name !== "string"
    ) {
      return null;
    }

    return user;
  } catch {
    return null;
  }
}
