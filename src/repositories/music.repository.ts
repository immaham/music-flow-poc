import type { Music } from "../types/music.js";

export class MusicRepository {
  private readonly libraries = new Map<number, Map<string, Music>>();

  save(userId: number, music: Music): void {
    let library = this.libraries.get(userId);

    if (!library) {
      library = new Map<string, Music>();

      this.libraries.set(userId, library);
    }

    library.set(music.telegramFileUniqueId, music);
  }

  findById(userId: number, id: string): Music | undefined {
    return this.libraries.get(userId)?.get(id);
  }

  findAll(userId: number): Music[] {
    const library = this.libraries.get(userId);

    return library ? Array.from(library.values()) : [];
  }

  count(userId: number): number {
    return this.libraries.get(userId)?.size ?? 0;
  }
}
