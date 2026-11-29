import type { IncomingMessage, ServerResponse } from "node:http";

import { TelegramOidcService } from "./telegram-oidc.service.js";
import { OidcStateService } from "./oidc-state.service.js";
import type { SessionService } from "./session.service.js";

import { createSessionCookie, readSessionCookie } from "./auth-cookie.js";

const COOKIE_NAME = "__Host-musicflow_oidc";

function createTransactionCookie(token: string): string {
  return [
    `${COOKIE_NAME}=${token}`,
    "HttpOnly",
    "Secure",
    "SameSite=Lax",
    "Path=/",
    "Max-Age=300",
  ].join("; ");
}

function clearTransactionCookie(): string {
  return [
    `${COOKIE_NAME}=`,
    "HttpOnly",
    "Secure",
    "SameSite=Lax",
    "Path=/",
    "Max-Age=0",
  ].join("; ");
}

function readTransactionCookie(header: string | undefined): string | null {
  const matches = (header ?? "")
    .split(";")
    .map((cookie) => cookie.trim())
    .filter((cookie) => cookie.startsWith(`${COOKIE_NAME}=`));

  if (matches.length !== 1) {
    return null;
  }

  const token = matches[0]?.slice(COOKIE_NAME.length + 1);

  return token && /^[a-f0-9]{64}$/.test(token) ? token : null;
}

export class BrowserAuthHandler {
  private readonly stateService = new OidcStateService();

  constructor(
    private readonly oidcService: TelegramOidcService,
    private readonly sessionService: SessionService,
  ) {}

  login(res: ServerResponse): void {
    try {
      const authorization = this.oidcService.createAuthorizationRequest();

      const browserToken = this.stateService.create(
        authorization.state,
        authorization.codeVerifier,
      );

      res.writeHead(302, {
        Location: authorization.url,
        "Set-Cookie": createTransactionCookie(browserToken),
        "Cache-Control": "no-store",
        "Referrer-Policy": "no-referrer",
      });

      res.end();
    } catch {
      res.writeHead(503, {
        "Content-Type": "application/json",
        "Cache-Control": "no-store",
      });

      res.end(
        JSON.stringify({
          error: "Unable to start authentication",
        }),
      );
    }
  }

  async callback(
    req: IncomingMessage,
    res: ServerResponse,
    url: URL,
  ): Promise<void> {
    res.setHeader("Cache-Control", "no-store");
    res.setHeader("Referrer-Policy", "no-referrer");

    const states = url.searchParams.getAll("state");
    const codes = url.searchParams.getAll("code");

    const state = states[0];
    const code = codes[0];

    const browserToken = readTransactionCookie(req.headers.cookie);

    const fail = (): void => {
      res.writeHead(303, {
        Location: "/?auth_error=telegram_login_failed",
        "Set-Cookie": clearTransactionCookie(),
      });

      res.end();
    };

    if (
      states.length !== 1 ||
      !state ||
      !/^[A-Za-z0-9_-]{43}$/.test(state) ||
      !browserToken
    ) {
      return fail();
    }

    const codeVerifier = this.stateService.consume(state, browserToken);

    if (
      !codeVerifier ||
      url.searchParams.has("error") ||
      codes.length !== 1 ||
      !code ||
      code.length > 8192
    ) {
      return fail();
    }

    try {
      const user = await this.oidcService.exchangeCode(code, codeVerifier);

      const previousToken = readSessionCookie(req.headers.cookie);

      const sessionToken = this.sessionService.create(user.id);

      if (previousToken) {
        this.sessionService.revoke(previousToken);
      }

      res.writeHead(303, {
        Location: "/",
        "Set-Cookie": [
          clearTransactionCookie(),
          createSessionCookie(sessionToken),
        ],
      });

      res.end();
    } catch (error) {
      console.error("Browser authentication failed:", {
        name: error instanceof Error ? error.name : "UnknownError",

        message:
          error instanceof Error &&
          /^(Telegram token exchange failed: \d{3}|Invalid Telegram token response|Invalid Telegram user ID|Invalid authorized party|crypto is not defined|fetch failed)$/.test(
            error.message,
          )
            ? error.message
            : undefined,

        code:
          error instanceof Error && "code" in error ? error.code : undefined,

        causeCode:
          error instanceof Error &&
          error.cause instanceof Error &&
          "code" in error.cause
            ? error.cause.code
            : undefined,
      });

      fail();
    }
  }
}
