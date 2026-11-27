import "dotenv/config";
import { Bot } from "grammy";
import { mapAudioToMusic } from "./mappers/audio.mapper.js";
import { TelegramFileService } from "./services/telegram-file.service.js";

const token = process.env.BOT_TOKEN;

if (!token) {
  throw new Error("BOT_TOKEN is not defined");
}

const bot = new Bot(token);

const telegramFileService = new TelegramFileService(bot.api, token);

bot.command("start", async (ctx) => {
  await ctx.reply("Welcome to MusicFlow! 🎵");
});

bot.on("message:audio", async (ctx) => {
  const music = mapAudioToMusic(ctx.message.audio);

  console.log("Music metadata:");
  console.dir(music, { depth: null });

  const downloadUrl = await telegramFileService.getDownloadUrl(
    music.telegramFileId,
  );

  const response = await fetch(downloadUrl, {
    method: "HEAD",
  });

  console.log("Telegram file response:", {
    status: response.status,
    ok: response.ok,
    contentType: response.headers.get("content-type"),
    contentLength: response.headers.get("content-length"),
    acceptRanges: response.headers.get("accept-ranges"),
  });

  await ctx.reply(
    `🎵 ${music.title}\n` +
      `👤 ${music.artist}\n` +
      `⏱ ${music.duration} seconds`,
  );
});

bot.catch((error) => {
  console.error("Bot error:", error);
});

process.once("SIGINT", async () => {
  console.log("SIGINT received");

  await bot.stop();

  console.log("Bot stopped");
});

process.once("SIGTERM", async () => {
  console.log("SIGTERM received");

  await bot.stop();

  console.log("Bot stopped");
});

console.log("Before bot.start");

await bot.start({
  onStart: (botInfo) => {
    console.log(`Bot @${botInfo.username} is running`);
  },
});

console.log("After bot.start");
