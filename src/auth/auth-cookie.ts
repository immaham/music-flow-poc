const COOKIE_NAME = "musicflow_session";
const MAX_AGE_SECONDS = 24 * 60 * 60;

export function createSessionCookie(token: string): string {
  return [
    `${COOKIE_NAME}=${token}`,
    "HttpOnly",
    "Secure",
    "SameSite=Lax",
    "Path=/",
    `Max-Age=${MAX_AGE_SECONDS}`,
  ].join("; ");
}

export function clearSessionCookie(): string {
  return [
    `${COOKIE_NAME}=`,
    "HttpOnly",
    "Secure",
    "SameSite=Lax",
    "Path=/",
    "Max-Age=0",
  ].join("; ");
}

export function readSessionCookie(
  cookieHeader: string | undefined,
): string | null {
  if (!cookieHeader) {
    return null;
  }

  const matches = cookieHeader
    .split(";")
    .map((cookie) => cookie.trim())
    .filter((cookie) => cookie.startsWith(`${COOKIE_NAME}=`));

  if (matches.length !== 1) {
    return null;
  }

  const token = matches[0]?.slice(COOKIE_NAME.length + 1);

  if (!token || !/^[a-f0-9]{64}$/.test(token)) {
    return null;
  }

  return token;
}
