import type { Api } from "grammy";

export class TelegramFileService {
  constructor(
    private readonly api: Api,
    private readonly token: string,
  ) {}

  async getDownloadUrl(fileId: string): Promise<string> {
    const file = await this.api.getFile(fileId);

    if (!file.file_path) {
      throw new Error("Telegram file path is unavailable");
    }

    return `https://api.telegram.org/file/bot${this.token}/${file.file_path}`;
  }
}
