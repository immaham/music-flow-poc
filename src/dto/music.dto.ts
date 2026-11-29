import type { Music } from "../types/music.js";

export type PublicMusic = Omit<Music, "telegramFileId" | "thumbnailFileId">;

export function toPublicMusic(music: Music): PublicMusic {
  return {
    telegramFileUniqueId: music.telegramFileUniqueId,
    title: music.title,
    artist: music.artist,
    duration: music.duration,
    fileName: music.fileName,
    mimeType: music.mimeType,
    fileSize: music.fileSize,
  };
}
