import test from "node:test";
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import type { AddressInfo } from "node:net";

import { createHttpServer } from "../../src/http/server.js";
import { MusicRepository } from "../../src/repositories/music.repository.js";
import { MusicStreamService } from "../../src/services/music-stream.service.js";
import { TelegramFileService } from "../../src/services/telegram-file.service.js";
import { SessionService } from "../../src/auth/session.service.js";
import type { Music } from "../../src/types/music.js";
import type { PublicMusic } from "../../src/dto/music.dto.js";

import { Bot } from "grammy";

const BOT_TOKEN = "123456:test-token";

function createInitData(userId: number): string {
  const params = new URLSearchParams({
    auth_date: String(Math.floor(Date.now() / 1000)),
    user: JSON.stringify({
      id: userId,
      first_name: `User ${userId}`,
    }),
  });

  params.sort();

  const dataCheckString = [...params.entries()]
    .map(([key, value]) => `${key}=${value}`)
    .join("\n");

  const secretKey = createHmac("sha256", "WebAppData")
    .update(BOT_TOKEN)
    .digest();

  const hash = createHmac("sha256", secretKey)
    .update(dataCheckString)
    .digest("hex");

  params.set("hash", hash);

  return params.toString();
}

function createMusic(id: string): Music {
  return {
    telegramFileId: `file-${id}`,
    telegramFileUniqueId: id,
    title: `Music ${id}`,
    artist: "Test Artist",
    duration: 120,
    fileName: `${id}.mp3`,
    mimeType: "audio/mpeg",
    fileSize: 1024,
    thumbnailFileId: `thumbnail-${id}`,
  };
}

test("authentication and cross-user authorization", async (t) => {
  const bot = new Bot(BOT_TOKEN);

  const repository = new MusicRepository();
  const sessions = new SessionService();

  const telegramFileService = new TelegramFileService(bot.api, BOT_TOKEN);

  const streamService = new MusicStreamService(telegramFileService);

  t.mock.method(streamService, "openStream", async () => {
    return new Response("test audio", {
      status: 200,
      headers: {
        "Content-Type": "audio/mpeg",
      },
    });
  });

  repository.save(111, createMusic("music-a"));
  repository.save(222, createMusic("music-b"));

  const { server } = createHttpServer(
    repository,
    streamService,
    sessions,
    BOT_TOKEN,
  );

  await new Promise<void>((resolve) => {
    server.listen(0, "127.0.0.1", resolve);
  });

  t.after(async () => {
    await new Promise<void>((resolve) => {
      server.close(() => resolve());
      server.closeAllConnections();
    });
  });

  const address = server.address() as AddressInfo;
  const baseUrl = `http://127.0.0.1:${address.port}`;

  // Authentication helpers

  async function authenticate(
    initData: string,
    cookie?: string,
  ): Promise<Response> {
    return fetch(`${baseUrl}/auth/telegram`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        ...(cookie ? { Cookie: cookie } : {}),
      },
      body: JSON.stringify({ initData }),
    });
  }

  async function login(userId: number): Promise<string> {
    const response = await authenticate(createInitData(userId));

    assert.equal(response.status, 200);

    const cookie = response.headers.get("set-cookie");

    assert.ok(cookie);
    assert.match(cookie, /HttpOnly/i);
    assert.match(cookie, /Secure/i);
    assert.match(cookie, /SameSite=Lax/i);

    await response.json();

    return cookie.split(";")[0]!;
  }

  async function request(
    path: string,
    cookie?: string,
    method = "GET",
  ): Promise<Response> {
    return fetch(`${baseUrl}${path}`, {
      method,
      headers: cookie ? { Cookie: cookie } : {},
    });
  }

  const cookieA = await login(111);
  const cookieB = await login(222);

  // Authentication tests

  await t.test("rejects unauthenticated requests", async () => {
    const response = await request("/music");

    assert.equal(response.status, 401);
  });

  await t.test("returns authenticated user identity", async () => {
    const response = await request("/auth/me", cookieA);

    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), {
      userId: 111,
    });
  });

  // Cross-user authorization tests

  await t.test("returns only user A music", async () => {
    const response = await request("/music", cookieA);

    assert.equal(response.status, 200);

    const music = (await response.json()) as PublicMusic[];

    assert.equal(music.length, 1);
    assert.equal(music[0]?.telegramFileUniqueId, "music-a");
  });

  await t.test("returns only user B music", async () => {
    const response = await request("/music", cookieB);

    assert.equal(response.status, 200);

    const music = (await response.json()) as PublicMusic[];

    assert.equal(music.length, 1);
    assert.equal(music[0]?.telegramFileUniqueId, "music-b");
  });

  await t.test("allows access to owned music", async () => {
    const response = await request("/music/music-a", cookieA);

    assert.equal(response.status, 200);
  });

  await t.test("rejects access to another user's music", async () => {
    const response = await request("/music/music-b", cookieA);

    assert.equal(response.status, 404);
  });

  // Streaming authorization tests

  await t.test("allows streaming owned music", async () => {
    const response = await request("/music/music-a/stream", cookieA);

    assert.equal(response.status, 200);
    assert.equal(await response.text(), "test audio");
  });

  await t.test("rejects streaming another user's music", async () => {
    const response = await request("/music/music-b/stream", cookieA);

    assert.equal(response.status, 404);
  });

  // Session security tests

  await t.test("ignores userId query parameter", async () => {
    const response = await request("/music?userId=222", cookieA);

    assert.equal(response.status, 200);

    const music = (await response.json()) as PublicMusic[];

    assert.equal(music.length, 1);
    assert.equal(music[0]?.telegramFileUniqueId, "music-a");
  });

  await t.test("rejects forged session cookies", async () => {
    const response = await request(
      "/music",
      `musicflow_session=${"a".repeat(64)}`,
    );

    assert.equal(response.status, 401);
  });

  // Public Music DTO tests

  await t.test("does not expose internal file IDs in library", async () => {
    const response = await request("/music", cookieA);

    assert.equal(response.status, 200);

    const music = (await response.json()) as PublicMusic[];

    assert.equal(music.length, 1);

    const track = music[0];

    assert.ok(track);
    assert.equal("telegramFileId" in track, false);
    assert.equal("thumbnailFileId" in track, false);
    assert.equal(track.telegramFileUniqueId, "music-a");
  });

  await t.test(
    "does not expose internal file IDs in music details",
    async () => {
      const response = await request("/music/music-a", cookieA);

      assert.equal(response.status, 200);

      const music = (await response.json()) as PublicMusic;

      assert.equal("telegramFileId" in music, false);
      assert.equal("thumbnailFileId" in music, false);
      assert.equal(music.telegramFileUniqueId, "music-a");
    },
  );

  // Replay protection tests

  const replayInitData = createInitData(333);

  let replayCookie: string;

  await t.test("accepts first use of valid initData", async () => {
    const response = await authenticate(replayInitData);

    assert.equal(response.status, 200);

    const cookie = response.headers.get("set-cookie");

    assert.ok(cookie);

    replayCookie = cookie.split(";")[0]!;

    assert.deepEqual(await response.json(), {
      user: {
        id: 333,
        firstName: "User 333",
      },
    });
  });

  await t.test("rejects replay without session", async () => {
    const response = await authenticate(replayInitData);

    assert.equal(response.status, 409);
    assert.equal(response.headers.get("set-cookie"), null);
  });

  await t.test("rejects replay with another user's session", async () => {
    const response = await authenticate(replayInitData, cookieB);

    assert.equal(response.status, 409);
    assert.equal(response.headers.get("set-cookie"), null);
  });

  await t.test("accepts replay with valid same-user session", async () => {
    assert.ok(replayCookie);

    const response = await authenticate(replayInitData, replayCookie);

    assert.equal(response.status, 200);
    assert.equal(response.headers.get("set-cookie"), null);

    const profile = await request("/auth/me", replayCookie);

    assert.equal(profile.status, 200);

    assert.deepEqual(await profile.json(), {
      userId: 333,
    });
  });

  await t.test("rejects replay after session logout", async () => {
    assert.ok(replayCookie);

    const logout = await request("/auth/logout", replayCookie, "POST");

    assert.equal(logout.status, 200);

    const response = await authenticate(replayInitData, replayCookie);

    assert.equal(response.status, 409);
    assert.equal(response.headers.get("set-cookie"), null);
  });

  // Logout tests

  await t.test("revokes session on logout", async () => {
    const logout = await request("/auth/logout", cookieA, "POST");

    assert.equal(logout.status, 200);

    const response = await request("/music", cookieA);

    assert.equal(response.status, 401);
  });

  await t.test("logout does not affect other users", async () => {
    const response = await request("/music", cookieB);

    assert.equal(response.status, 200);
  });
});
