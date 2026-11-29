export interface Music {
  telegramFileUniqueId: string;
  title: string;
  artist: string;
  duration: number;
  fileName: string | null;
  mimeType: string | null;
  fileSize: number | null;
}
