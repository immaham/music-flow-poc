import "dotenv/config";

import { Bot } from "grammy";

import { mapAudioToMusic } from "./mappers/audio.mapper.js";
import { TelegramFileService } from "./services/telegram-file.service.js";
import { MusicRepository } from "./repositories/music.repository.js";
import { createHttpServer } from "./http/server.js";
import { MusicStreamService } from "./services/music-stream.service.js";
import { SessionService } from "./auth/session.service.js";
import { TelegramOidcService } from "./auth/telegram-oidc.service.js";
import { BrowserAuthHandler } from "./auth/browser-auth.handler.js";
import { startResourceMonitor } from "./monitoring/resource-monitor.js";

const token = process.env.BOT_TOKEN;

if (!token) {
  throw new Error("BOT_TOKEN is not defined");
}

const PORT = 3001;
const SHUTDOWN_TIMEOUT_MS = 10_000;

const bot = new Bot(token);

const telegramFileService = new TelegramFileService(bot.api, token);

const musicStreamService = new MusicStreamService(telegramFileService);

const musicRepository = new MusicRepository();

const sessionService = new SessionService();

const clientId = process.env.TELEGRAM_CLIENT_ID;
const clientSecret = process.env.TELEGRAM_CLIENT_SECRET;
const appUrl = process.env.APP_URL;

if (!clientId || !clientSecret || !appUrl) {
  throw new Error("Missing Telegram OIDC configuration");
}

const publicUrl = new URL(appUrl);

if (
  publicUrl.protocol !== "https:" ||
  publicUrl.username ||
  publicUrl.password ||
  publicUrl.pathname !== "/" ||
  publicUrl.search ||
  publicUrl.hash
) {
  throw new Error("APP_URL must be an HTTPS origin");
}

const oidcService = new TelegramOidcService({
  clientId,
  clientSecret,
  redirectUri: new URL("/api/auth/browser/callback", publicUrl).toString(),
});

const browserAuthHandler = new BrowserAuthHandler(oidcService, sessionService);

const {
  server: httpServer,
  abortActiveStreams,
  getActiveStreamCount,
} = createHttpServer(
  musicRepository,
  musicStreamService,
  sessionService,
  token,
  browserAuthHandler,
);

const stopResourceMonitor =
  process.env.RESOURCE_MONITOR === "true"
    ? startResourceMonitor({
        intervalMs: 2000,
        getActiveStreamCount,
      })
    : undefined;

bot.command("start", async (ctx) => {
  await ctx.reply("Welcome to MusicFlow! 🎵");
});

bot.use(async (ctx, next) => {
  if (ctx.chat?.type !== "private" || !ctx.from) {
    return;
  }

  await next();
});

bot.on("message:audio", async (ctx) => {
  const userId = ctx.from.id;

  const music = mapAudioToMusic(ctx.message.audio);

  musicRepository.save(userId, music);

  console.log("Music received:", {
    userId,
    totalMusic: musicRepository.count(userId),
  });

  await ctx.reply(
    `🎵 ${music.title}\n` +
      `👤 ${music.artist}\n` +
      `⏱ ${music.duration} seconds`,
  );
});

bot.command("library", async (ctx) => {
  const userId = ctx.from?.id;

  if (!userId) {
    return;
  }

  const musicList = musicRepository.findAll(userId);

  if (musicList.length === 0) {
    await ctx.reply("Your music library is empty.");
    return;
  }

  const message = musicList
    .map((music, index) => `${index + 1}. ${music.title} — ${music.artist}`)
    .join("\n");

  await ctx.reply(message);
});

bot.catch(() => {
  console.error("Bot middleware error");
});

let isShuttingDown = false;

async function shutdown(signal: string): Promise<void> {
  if (isShuttingDown) {
    return;
  }

  isShuttingDown = true;

  stopResourceMonitor?.();

  console.log(`${signal} received`);

  console.log("Shutdown started:", {
    activeStreams: getActiveStreamCount(),
  });

  const forceShutdown = setTimeout(() => {
    console.error("Shutdown timeout exceeded");

    httpServer.closeAllConnections();

    process.exit(1);
  }, SHUTDOWN_TIMEOUT_MS);

  try {
    const closeServer = new Promise<void>((resolve, reject) => {
      httpServer.close((error) => {
        if (error) {
          reject(error);
          return;
        }

        resolve();
      });
    });

    abortActiveStreams();

    await Promise.all([closeServer, bot.stop()]);

    console.log("Shutdown completed");
  } catch {
    console.error("Shutdown failed");

    httpServer.closeAllConnections();

    process.exitCode = 1;
  } finally {
    clearTimeout(forceShutdown);
  }
}

process.once("SIGINT", () => {
  void shutdown("SIGINT");
});

process.once("SIGTERM", () => {
  void shutdown("SIGTERM");
});

httpServer.listen(PORT, "127.0.0.1", () => {
  console.log(`HTTP server is running at http://127.0.0.1:${PORT}`);
});

try {
  await bot.start({
    onStart: (botInfo) => {
      console.log(`Bot @${botInfo.username} is running`);
    },
  });
} catch {
  console.error("Bot polling failed");

  process.exitCode = 1;

  await shutdown("BOT_FAILURE");
}
