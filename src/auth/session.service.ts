import { randomBytes } from "node:crypto";

const SESSION_TTL_MS = 24 * 60 * 60 * 1000;

interface Session {
  userId: number;
  expiresAt: number;
}

export class SessionService {
  private readonly sessions = new Map<string, Session>();

  create(userId: number): string {
    this.removeExpiredSessions();

    const token = randomBytes(32).toString("hex");

    this.sessions.set(token, {
      userId,
      expiresAt: Date.now() + SESSION_TTL_MS,
    });

    return token;
  }

  validate(token: string): number | null {
    const session = this.sessions.get(token);

    if (!session) {
      return null;
    }

    if (session.expiresAt <= Date.now()) {
      this.sessions.delete(token);

      return null;
    }

    return session.userId;
  }

  revoke(token: string): void {
    this.sessions.delete(token);
  }

  private removeExpiredSessions(): void {
    const now = Date.now();

    for (const [token, session] of this.sessions) {
      if (session.expiresAt <= now) {
        this.sessions.delete(token);
      }
    }
  }
}
