import { randomBytes } from "node:crypto";

const SESSION_TTL_MS = 24 * 60 * 60 * 1000;
const MAX_SESSIONS = 10_000;
const MAX_SESSIONS_PER_USER = 5;

interface Session {
  userId: number;
  expiresAt: number;
}

export class SessionLimitError extends Error {
  constructor() {
    super("Session limit exceeded");
    this.name = "SessionLimitError";
  }
}

export class SessionService {
  private readonly sessions = new Map<string, Session>();

  create(userId: number): string {
    this.removeExpiredSessions();

    const userSessions = [...this.sessions.entries()].filter(
      ([, session]) => session.userId === userId,
    );

    if (userSessions.length >= MAX_SESSIONS_PER_USER) {
      const oldest = userSessions[0];

      if (oldest) {
        this.sessions.delete(oldest[0]);
      }
    }

    if (this.sessions.size >= MAX_SESSIONS) {
      throw new SessionLimitError();
    }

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
