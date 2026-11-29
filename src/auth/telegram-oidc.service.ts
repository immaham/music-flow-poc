import { createHash, randomBytes } from "node:crypto";
import { createRemoteJWKSet, jwtVerify } from "jose";

const ISSUER = "https://oauth.telegram.org";
const AUTH_URL = `${ISSUER}/auth`;
const TOKEN_URL = `${ISSUER}/token`;
const JWKS_URL = `${ISSUER}/.well-known/jwks.json`;

export interface OidcConfig {
  clientId: string;
  clientSecret: string;
  redirectUri: string;
}

export interface OidcUser {
  id: number;
  firstName: string;
}

export interface AuthorizationRequest {
  url: string;
  state: string;
  codeVerifier: string;
}

export class TelegramOidcService {
  private readonly jwks = createRemoteJWKSet(new URL(JWKS_URL), {
    timeoutDuration: 10_000,
  });

  constructor(private readonly config: OidcConfig) {}

  createAuthorizationRequest(): AuthorizationRequest {
    const state = randomBytes(32).toString("base64url");

    const codeVerifier = randomBytes(32).toString("base64url");

    const codeChallenge = createHash("sha256")
      .update(codeVerifier)
      .digest("base64url");

    const url = new URL(AUTH_URL);

    url.searchParams.set("client_id", this.config.clientId);
    url.searchParams.set("redirect_uri", this.config.redirectUri);
    url.searchParams.set("response_type", "code");
    url.searchParams.set("scope", "openid profile");
    url.searchParams.set("state", state);
    url.searchParams.set("code_challenge", codeChallenge);
    url.searchParams.set("code_challenge_method", "S256");

    return {
      url: url.toString(),
      state,
      codeVerifier,
    };
  }

  async exchangeCode(code: string, codeVerifier: string): Promise<OidcUser> {
    const credentials = Buffer.from(
      `${this.config.clientId}:${this.config.clientSecret}`,
    ).toString("base64");

    const body = new URLSearchParams({
      grant_type: "authorization_code",
      code,
      client_id: this.config.clientId,
      redirect_uri: this.config.redirectUri,
      code_verifier: codeVerifier,
    });

    const response = await fetch(TOKEN_URL, {
      method: "POST",
      headers: {
        Authorization: `Basic ${credentials}`,
        "Content-Type": "application/x-www-form-urlencoded",
        Accept: "application/json",
      },
      body,
      signal: AbortSignal.timeout(15_000),
      redirect: "error",
    });

    if (!response.ok) {
      await response.body?.cancel();

      throw new Error(`Telegram token exchange failed: ${response.status}`);
    }

    const data: unknown = await response.json();

    if (
      typeof data !== "object" ||
      data === null ||
      !("id_token" in data) ||
      typeof data.id_token !== "string"
    ) {
      throw new Error("Invalid Telegram token response");
    }

    return this.verifyIdToken(data.id_token);
  }

  private async verifyIdToken(idToken: string): Promise<OidcUser> {
    const { payload } = await jwtVerify(idToken, this.jwks, {
      issuer: ISSUER,
      audience: this.config.clientId,
      algorithms: ["RS256"],
      requiredClaims: ["sub", "iat", "exp", "id"],
      maxTokenAge: "5m",
      clockTolerance: 30,
    });

    const rawId = payload.id;

    const id =
      typeof rawId === "number"
        ? rawId
        : typeof rawId === "string" && /^[1-9]\d*$/.test(rawId)
          ? Number(rawId)
          : NaN;

    if (!Number.isSafeInteger(id) || id <= 0) {
      throw new Error("Invalid Telegram user ID");
    }

    if (
      Array.isArray(payload.aud) &&
      payload.aud.length > 1 &&
      payload.azp !== this.config.clientId
    ) {
      throw new Error("Invalid authorized party");
    }

    if (payload.azp !== undefined && payload.azp !== this.config.clientId) {
      throw new Error("Invalid authorized party");
    }

    const firstName =
      typeof payload.given_name === "string" && payload.given_name.trim()
        ? payload.given_name
        : typeof payload.name === "string" && payload.name.trim()
          ? payload.name
          : "Telegram User";

    return {
      id,
      firstName,
    };
  }
}
