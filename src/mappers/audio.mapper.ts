import type { Audio } from "grammy/types";
import type { Music } from "../types/music.js";

export function mapAudioToMusic(audio: Audio): Music {
  return {
    telegramFileId: audio.file_id,
    telegramFileUniqueId: audio.file_unique_id,

    title: audio.title ?? audio.file_name ?? "Unknown Title",
    artist: audio.performer ?? "Unknown Artist",

    duration: audio.duration,
    fileName: audio.file_name ?? null,
    mimeType: audio.mime_type ?? null,
    fileSize: audio.file_size ?? null,

    thumbnailFileId: audio.thumbnail?.file_id ?? null,
  };
}
