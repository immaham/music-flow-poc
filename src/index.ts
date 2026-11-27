import "dotenv/config";
import { Bot } from "grammy";
import { mapAudioToMusic } from "./mappers/audio.mapper.js";
import { TelegramFileService } from "./services/telegram-file.service.js";
import { MusicRepository } from "./repositories/music.repository.js";
import { createHttpServer } from "./http/server.js";

const token = process.env.BOT_TOKEN;

if (!token) {
  throw new Error("BOT_TOKEN is not defined");
}

const bot = new Bot(token);

const telegramFileService = new TelegramFileService(bot.api, token);

const musicRepository = new MusicRepository();

const httpServer = createHttpServer(musicRepository);

bot.command("start", async (ctx) => {
  await ctx.reply("Welcome to MusicFlow! 🎵");
});

bot.on("message:audio", async (ctx) => {
  const music = mapAudioToMusic(ctx.message.audio);

  musicRepository.save(music);

  console.log("Music metadata:");
  console.dir(music, { depth: null });

  console.log("Total music:", musicRepository.count());

  await ctx.reply(
    `🎵 ${music.title}\n` +
      `👤 ${music.artist}\n` +
      `⏱ ${music.duration} seconds`,
  );
});

bot.catch((error) => {
  console.error("Bot error:", error);
});

async function shutdown(signal: string): Promise<void> {
  console.log(`${signal} received`);

  httpServer.close();

  await bot.stop();

  console.log("Shutdown initiated");
}

process.once("SIGINT", () => {
  void shutdown("SIGINT").catch(console.error);
});

process.once("SIGTERM", () => {
  void shutdown("SIGTERM").catch(console.error);
});

console.log("Before bot.start");

bot.command("library", async (ctx) => {
  const musicList = musicRepository.findAll();

  if (musicList.length === 0) {
    await ctx.reply("Your music library is empty.");
    return;
  }

  const message = musicList
    .map((music, index) => `${index + 1}. ${music.title} — ${music.artist}`)
    .join("\n");

  await ctx.reply(message);
});

httpServer.listen(3001, "127.0.0.1", () => {
  console.log("HTTP server is running at http://127.0.0.1:3001");
});

await bot.start({
  onStart: (botInfo) => {
    console.log(`Bot @${botInfo.username} is running`);
  },
});

console.log("After bot.start");
