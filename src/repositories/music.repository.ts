import type { Music } from "../types/music.js";

export class MusicRepository {
  private readonly music = new Map<string, Music>();

  save(music: Music): void {
    this.music.set(music.telegramFileUniqueId, music);
  }

  findById(id: string): Music | undefined {
    return this.music.get(id);
  }

  findAll(): Music[] {
    return Array.from(this.music.values());
  }

  count(): number {
    return this.music.size;
  }
}
