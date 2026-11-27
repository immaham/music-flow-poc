export interface Music {
  telegramFileId: string;
  telegramFileUniqueId: string;

  title: string;
  artist: string;

  duration: number;
  fileName: string | null;
  mimeType: string | null;
  fileSize: number | null;

  thumbnailFileId: string | null;
}
