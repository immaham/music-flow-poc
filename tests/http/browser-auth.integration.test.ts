import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import type { AddressInfo } from "node:net";
import { Bot } from "grammy";
import { createHttpServer } from "../../src/http/server.js";
import { MusicRepository } from "../../src/repositories/music.repository.js";
import { MusicStreamService } from "../../src/services/music-stream.service.js";
import { TelegramFileService } from "../../src/services/telegram-file.service.js";
import { SessionService } from "../../src/auth/session.service.js";
import { TelegramOidcService } from "../../src/auth/telegram-oidc.service.js";
import { BrowserAuthHandler } from "../../src/auth/browser-auth.handler.js";

const BOT_TOKEN = "123456:test-token";
const REDIRECT_URI = "https://example.com/api/auth/browser/callback";

test("browser authentication and authorization", async (t) => {
  const bot = new Bot(BOT_TOKEN);
  const repository = new MusicRepository();
  const sessions = new SessionService();
  const streamService = new MusicStreamService(
    new TelegramFileService(bot.api, BOT_TOKEN),
  );
  const oidc = new TelegramOidcService({
    clientId: "123456",
    clientSecret: "test-secret",
    redirectUri: REDIRECT_URI,
  });
  const handler = new BrowserAuthHandler(oidc, sessions);
  const exchange = t.mock.method(
    oidc,
    "exchangeCode",
    async (code: string, verifier: string) => {
      assert.match(verifier, /^[A-Za-z0-9_-]{43}$/);
      if (code === "failed")
        throw new Error("Telegram token exchange failed: 400");
      return { id: 111, firstName: "Test User" };
    },
  );
  for (const [userId, id] of [
    [111, "music-a"],
    [222, "music-b"],
  ] as const) {
    repository.save(userId, {
      telegramFileId: `file-${id}`,
      telegramFileUniqueId: id,
      title: id,
      artist: "Test",
      duration: 120,
      fileName: null,
      mimeType: "audio/mpeg",
      fileSize: 10,
      thumbnailFileId: null,
    });
  }
  const { server } = createHttpServer(
    repository,
    streamService,
    sessions,
    BOT_TOKEN,
    handler,
  );
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  t.after(async () => {
    await new Promise<void>((resolve) => {
      server.close(() => resolve());
      server.closeAllConnections();
    });
  });
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const request = (path: string, cookie?: string, method = "GET") =>
    fetch(base + path, {
      method,
      redirect: "manual",
      headers: cookie ? { Cookie: cookie } : {},
    });
  async function login() {
    const res = await request("/auth/browser/login");
    assert.equal(res.status, 302);
    const location = new URL(res.headers.get("location")!);
    const header = res.headers.get("set-cookie")!;
    assert.match(header, /HttpOnly/);
    assert.match(header, /Secure/);
    assert.match(header, /SameSite=Lax/);
    return {
      state: location.searchParams.get("state")!,
      challenge: location.searchParams.get("code_challenge")!,
      cookie: header.split(";")[0]!,
      location,
    };
  }
  const callback = (state: string, cookie?: string, code = "valid") =>
    request(
      `/auth/browser/callback?${new URLSearchParams({ state, code })}`,
      cookie,
    );
  function rejected(res: Response) {
    assert.equal(res.status, 303);
    assert.equal(
      res.headers.get("location"),
      "/?auth_error=telegram_login_failed",
    );
    const cookie = res.headers.get("set-cookie") ?? "";
    assert.match(cookie, /Max-Age=0/);
    assert.doesNotMatch(cookie, /musicflow_session=/);
  }
  await t.test("creates authorization redirect with PKCE", async () => {
    const a = await login();
    assert.equal(a.location.origin, "https://oauth.telegram.org");
    assert.equal(a.location.searchParams.get("redirect_uri"), REDIRECT_URI);
    assert.equal(a.location.searchParams.get("code_challenge_method"), "S256");
    assert.match(a.state, /^[A-Za-z0-9_-]{43}$/);
    assert.match(a.challenge, /^[A-Za-z0-9_-]{43}$/);
  });
  await t.test("rejects missing state", async () => {
    const a = await login();
    const before = exchange.mock.callCount();
    rejected(await request("/auth/browser/callback?code=valid", a.cookie));
    assert.equal(exchange.mock.callCount(), before);
  });
  await t.test("rejects unknown state", async () => {
    const a = await login();
    const before = exchange.mock.callCount();
    rejected(await callback("x".repeat(43), a.cookie));
    assert.equal(exchange.mock.callCount(), before);
  });
  await t.test("rejects missing transaction cookie", async () => {
    const a = await login();
    const before = exchange.mock.callCount();
    rejected(await callback(a.state));
    assert.equal(exchange.mock.callCount(), before);
  });
  await t.test("rejects mismatched browser binding", async () => {
    const a = await login();
    const b = await login();
    const before = exchange.mock.callCount();
    rejected(await callback(a.state, b.cookie));
    assert.equal(exchange.mock.callCount(), before);
  });
  await t.test("rejects duplicate state parameters", async () => {
    const a = await login();
    const before = exchange.mock.callCount();
    rejected(
      await request(
        `/auth/browser/callback?state=${a.state}&state=${a.state}&code=valid`,
        a.cookie,
      ),
    );
    assert.equal(exchange.mock.callCount(), before);
  });
  await t.test("rejects failed exchange and consumes state", async () => {
    const a = await login();
    const before = exchange.mock.callCount();
    rejected(await callback(a.state, a.cookie, "failed"));
    rejected(await callback(a.state, a.cookie));
    assert.equal(exchange.mock.callCount(), before + 1);
  });
  await t.test(
    "creates session, verifies PKCE binding, isolates library and rejects replay",
    async () => {
      const a = await login();
      const oldToken = sessions.create(222);
      const before = exchange.mock.callCount();
      const res = await callback(
        a.state,
        `${a.cookie}; musicflow_session=${oldToken}`,
      );
      assert.equal(res.status, 303);
      assert.equal(res.headers.get("location"), "/");
      assert.equal(exchange.mock.callCount(), before + 1);
      const verifier = exchange.mock.calls[before]!.arguments[1];
      assert.equal(
        createHash("sha256").update(verifier).digest("base64url"),
        a.challenge,
      );
      const header = res.headers.get("set-cookie") ?? "";
      const cookie = header.match(/musicflow_session=[a-f0-9]{64}/)?.[0];
      assert.ok(cookie);
      assert.equal(sessions.validate(oldToken), null);
      const me = await request("/auth/me", cookie);
      assert.equal(me.status, 200);
      assert.deepEqual(await me.json(), { userId: 111 });
      const library = await request("/music", cookie);
      assert.equal(library.status, 200);
      assert.deepEqual(
        ((await library.json()) as { telegramFileUniqueId: string }[]).map(
          (m) => m.telegramFileUniqueId,
        ),
        ["music-a"],
      );
      assert.equal((await request("/music/music-b", cookie)).status, 404);
      assert.equal(
        (await request("/music/music-b/stream", cookie)).status,
        404,
      );
      rejected(await callback(a.state, a.cookie));
      assert.equal(exchange.mock.callCount(), before + 1);
      assert.equal((await request("/auth/logout", cookie, "POST")).status, 200);
      assert.equal((await request("/music", cookie)).status, 401);
    },
  );
});
