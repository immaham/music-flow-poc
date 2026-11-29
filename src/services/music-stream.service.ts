import type { Music } from "../types/music.js";
import type { TelegramFileService } from "./telegram-file.service.js";

export class MusicStreamService {
  constructor(private readonly telegramFileService: TelegramFileService) {}

  async openStream(music: Music, signal?: AbortSignal): Promise<Response> {
    signal?.throwIfAborted();

    const downloadUrl = await this.telegramFileService.getDownloadUrl(
      music.telegramFileId,
      signal,
    );

    signal?.throwIfAborted();

    const response = await fetch(downloadUrl, {
      method: "GET",
      signal,
    });

    if (!response.ok || !response.body) {
      await response.body?.cancel();

      throw new Error(`Telegram file request failed: ${response.status}`);
    }

    return response;
  }
}
