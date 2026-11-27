import "dotenv/config";
import { Bot } from "grammy";

const token = process.env.BOT_TOKEN;

if (!token) {
  throw new Error("BOT_TOKEN is not defined");
}

const bot = new Bot(token);

bot.command("start", async (ctx) => {
  await ctx.reply("Welcome to MusicFlow! 🎵");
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
