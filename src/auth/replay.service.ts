const REPLAY_TTL_MS = 6 * 60 * 1000;
const MAX_ENTRIES = 20_000;

export class ReplayService {
  private readonly entries = new Map<string, number>();

  has(hash: string): boolean {
    const expiresAt = this.entries.get(hash);

    if (expiresAt === undefined) {
      return false;
    }

    if (expiresAt <= Date.now()) {
      this.entries.delete(hash);
      return false;
    }

    return true;
  }

  remember(hash: string): boolean {
    this.removeExpiredEntries();

    if (this.entries.has(hash)) {
      return false;
    }

    if (this.entries.size >= MAX_ENTRIES) {
      return false;
    }

    this.entries.set(hash, Date.now() + REPLAY_TTL_MS);

    return true;
  }

  private removeExpiredEntries(): void {
    const now = Date.now();

    for (const [hash, expiresAt] of this.entries) {
      if (expiresAt <= now) {
        this.entries.delete(hash);
      }
    }
  }
}
