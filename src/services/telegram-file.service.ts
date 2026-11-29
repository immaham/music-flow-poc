import type { Api } from "grammy";
import { AbortController as PolyfillAbortController } from "abort-controller";

export class TelegramFileService {
  constructor(
    private readonly api: Api,
    private readonly token: string,
  ) {}

  async getDownloadUrl(fileId: string, signal?: AbortSignal): Promise<string> {
    signal?.throwIfAborted();

    const controller = new PolyfillAbortController();

    const onAbort = () => {
      controller.abort();
    };

    signal?.addEventListener("abort", onAbort, {
      once: true,
    });

    try {
      const file = await this.api.getFile(fileId, controller.signal);

      signal?.throwIfAborted();

      if (!file.file_path) {
        throw new Error("Telegram file path is unavailable");
      }

      return `https://api.telegram.org/file/bot${this.token}/${file.file_path}`;
    } finally {
      signal?.removeEventListener("abort", onAbort);
    }
  }
}
