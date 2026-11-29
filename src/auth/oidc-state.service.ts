import { randomBytes, timingSafeEqual } from "node:crypto";

const STATE_TTL_MS = 5 * 60 * 1000;
const MAX_PENDING_STATES = 5_000;

interface PendingAuthorization {
  codeVerifier: string;
  browserToken: string;
  expiresAt: number;
}

export class OidcStateService {
  private readonly states = new Map<string, PendingAuthorization>();

  create(state: string, codeVerifier: string): string {
    this.removeExpiredStates();

    if (this.states.has(state)) {
      throw new Error("Duplicate authorization state");
    }

    if (this.states.size >= MAX_PENDING_STATES) {
      throw new Error("Authorization capacity exceeded");
    }

    const browserToken = randomBytes(32).toString("hex");

    this.states.set(state, {
      codeVerifier,
      browserToken,
      expiresAt: Date.now() + STATE_TTL_MS,
    });

    return browserToken;
  }

  consume(state: string, browserToken: string): string | null {
    const pending = this.states.get(state);

    if (!pending) {
      return null;
    }

    if (pending.expiresAt <= Date.now()) {
      this.states.delete(state);
      return null;
    }

    if (!/^[a-f0-9]{64}$/.test(browserToken)) {
      return null;
    }

    const expected = Buffer.from(pending.browserToken, "hex");

    const received = Buffer.from(browserToken, "hex");

    if (!timingSafeEqual(expected, received)) {
      return null;
    }

    this.states.delete(state);

    return pending.codeVerifier;
  }

  private removeExpiredStates(): void {
    const now = Date.now();

    for (const [state, pending] of this.states) {
      if (pending.expiresAt <= now) {
        this.states.delete(state);
      }
    }
  }
}
