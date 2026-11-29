import type { Music } from "../types/music.js";
import type { TelegramFileService } from "./telegram-file.service.js";

export class MusicStreamService {
  constructor(private readonly telegramFileService: TelegramFileService) {}

  async openStream(
    music: Music,
    signal?: AbortSignal,
    range?: string,
  ): Promise<Response> {
    signal?.throwIfAborted();

    const downloadUrl = await this.telegramFileService.getDownloadUrl(
      music.telegramFileId,
      signal,
    );

    signal?.throwIfAborted();

    const headers: Record<string, string> = {
      "Accept-Encoding": "identity",
    };

    if (range) {
      headers["Range"] = range;
    }

    const response = await fetch(downloadUrl, {
      method: "GET",
      headers,
      signal,
    });

    if (response.status === 416 && range) {
      return response;
    }

    if (!response.ok || !response.body) {
      await response.body?.cancel();

      throw new Error(`Telegram file request failed: ${response.status}`);
    }

    return response;
  }
}
