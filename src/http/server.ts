import {
  createServer,
  type IncomingMessage,
  type ServerResponse,
} from "node:http";
import { Readable, Transform } from "node:stream";
import { pipeline } from "node:stream/promises";
import type { MusicStreamService } from "../services/music-stream.service.js";
import type { MusicRepository } from "../repositories/music.repository.js";
import {
  type SessionService,
  SessionLimitError,
} from "../auth/session.service.js";
import { validateTelegramInitData } from "../auth/telegram-auth.js";
import {
  createSessionCookie,
  clearSessionCookie,
  readSessionCookie,
} from "../auth/auth-cookie.js";
import { ReplayService } from "../auth/replay.service.js";
import { readJsonBody, RequestBodyError } from "./request-body.js";
import { toPublicMusic } from "../dto/music.dto.js";
import type { BrowserAuthHandler } from "../auth/browser-auth.handler.js";

const UPSTREAM_TIMEOUT_MS = 15_000;

function sendJson(
  res: ServerResponse,
  statusCode: number,
  data: unknown,
): void {
  res.writeHead(statusCode, {
    "Content-Type": "application/json; charset=utf-8",
  });

  res.end(JSON.stringify(data));
}

export function createHttpServer(
  musicRepository: MusicRepository,
  musicStreamService: MusicStreamService,
  sessionService: SessionService,
  botToken: string,
  browserAuthHandler?: BrowserAuthHandler,
) {
  const activeStreams = new Set<AbortController>();

  const replayService = new ReplayService();

  async function handleRequest(
    req: IncomingMessage,
    res: ServerResponse,
  ): Promise<void> {
    const url = new URL(req.url ?? "/", "http://localhost");

    const pathname = url.pathname;

    res.setHeader("Cache-Control", "no-store");

    if (pathname === "/health" && req.method === "GET") {
      return sendJson(res, 200, {
        status: "ok",
      });
    }

    if (pathname === "/auth/browser/login" && req.method === "GET") {
      if (!browserAuthHandler) {
        return sendJson(res, 503, {
          error: "Browser authentication unavailable",
        });
      }

      return browserAuthHandler.login(res);
    }

    if (pathname === "/auth/browser/callback" && req.method === "GET") {
      if (!browserAuthHandler) {
        return sendJson(res, 503, {
          error: "Browser authentication unavailable",
        });
      }

      return browserAuthHandler.callback(req, res, url);
    }

    if (pathname === "/auth/telegram" && req.method === "POST") {
      let body: unknown;

      try {
        body = await readJsonBody(req);
      } catch (error) {
        if (error instanceof RequestBodyError) {
          res.setHeader("Connection", "close");

          return sendJson(res, error.statusCode, {
            error: error.message,
          });
        }

        throw error;
      }

      if (
        typeof body !== "object" ||
        body === null ||
        !("initData" in body) ||
        typeof body.initData !== "string"
      ) {
        return sendJson(res, 400, {
          error: "Invalid Request Body",
        });
      }

      const user = validateTelegramInitData(body.initData, botToken);

      if (!user) {
        return sendJson(res, 401, {
          error: "Invalid Telegram Authentication",
        });
      }

      const hash = new URLSearchParams(body.initData)
        .get("hash")!
        .toLowerCase();

      const previousToken = readSessionCookie(req.headers.cookie);

      const previousUserId = previousToken
        ? sessionService.validate(previousToken)
        : null;

      if (replayService.has(hash)) {
        if (previousUserId === user.id) {
          return sendJson(res, 200, {
            user: {
              id: user.id,
              firstName: user.first_name,
            },
          });
        }

        return sendJson(res, 409, {
          error: "Telegram authentication already used",
        });
      }

      let sessionToken: string;

      try {
        sessionToken = sessionService.create(user.id);
      } catch (error) {
        if (error instanceof SessionLimitError) {
          return sendJson(res, 503, {
            error: "Session capacity exceeded",
          });
        }

        throw error;
      }

      if (!replayService.remember(hash)) {
        sessionService.revoke(sessionToken);

        return sendJson(res, 503, {
          error: "Authentication capacity exceeded",
        });
      }

      if (previousToken) {
        sessionService.revoke(previousToken);
      }

      res.setHeader("Set-Cookie", createSessionCookie(sessionToken));

      return sendJson(res, 200, {
        user: {
          id: user.id,
          firstName: user.first_name,
        },
      });
    }

    const sessionToken = readSessionCookie(req.headers.cookie);

    const userId = sessionToken ? sessionService.validate(sessionToken) : null;

    if (userId === null) {
      return sendJson(res, 401, {
        error: "Authentication Required",
      });
    }

    if (pathname === "/auth/me" && req.method === "GET") {
      return sendJson(res, 200, {
        userId,
      });
    }

    if (pathname === "/auth/logout" && req.method === "POST") {
      if (sessionToken) {
        sessionService.revoke(sessionToken);
      }

      res.setHeader("Set-Cookie", clearSessionCookie());

      return sendJson(res, 200, {
        success: true,
      });
    }

    if (req.method !== "GET") {
      res.setHeader("Allow", "GET");

      return sendJson(res, 405, {
        error: "Method Not Allowed",
      });
    }

    if (pathname === "/music") {
      return sendJson(
        res,
        200,
        musicRepository.findAll(userId).map(toPublicMusic),
      );
    }
    const streamMatch = pathname.match(/^\/music\/([a-zA-Z0-9_-]+)\/stream$/);

    const streamMusicId = streamMatch?.[1];

    if (streamMusicId) {
      const music = musicRepository.findById(userId, streamMusicId);

      if (!music) {
        return sendJson(res, 404, {
          error: "Music Not Found",
        });
      }

      const controller = new AbortController();

      activeStreams.add(controller);

      let timedOut = false;
      let totalBytes = 0;
      let totalChunks = 0;

      const startedAt = performance.now();

      const timeout = setTimeout(() => {
        timedOut = true;
        controller.abort();
      }, UPSTREAM_TIMEOUT_MS);

      const onClose = () => {
        if (!res.writableFinished) {
          controller.abort();
        }
      };

      res.once("close", onClose);

      try {
        const upstream = await musicStreamService.openStream(
          music,
          controller.signal,
          req.headers.range,
        );

        clearTimeout(timeout);

        controller.signal.throwIfAborted();

        if (upstream.status === 416) {
          const contentRange = upstream.headers.get("content-range");

          if (contentRange) {
            res.setHeader("Content-Range", contentRange);
          }

          await upstream.body?.cancel();

          return sendJson(res, 416, {
            error: "Range Not Satisfiable",
          });
        }

        const contentRange = upstream.headers.get("content-range");

        if (upstream.status === 206 && !contentRange) {
          await upstream.body?.cancel();

          throw new Error("Invalid upstream partial response");
        }

        if (contentRange && upstream.status === 206) {
          res.setHeader("Content-Range", contentRange);
        }

        if (upstream.status === 206) {
          res.setHeader("Accept-Ranges", "bytes");
        } else {
          const acceptRanges = upstream.headers.get("accept-ranges");

          if (acceptRanges) {
            res.setHeader("Accept-Ranges", acceptRanges);
          }
        }

        if (!upstream.body) {
          throw new Error("Audio stream is unavailable");
        }

        const audioStream = Readable.fromWeb(upstream.body);

        res.setHeader(
          "Content-Type",
          music.mimeType?.startsWith("audio/")
            ? music.mimeType
            : "application/octet-stream",
        );

        res.setHeader("Cache-Control", "no-store");

        const contentLength = upstream.headers.get("content-length");

        if (contentLength && !upstream.headers.get("content-encoding")) {
          res.setHeader("Content-Length", contentLength);
        }

        res.statusCode = upstream.status;

        const monitorStream = new Transform({
          transform(chunk: Buffer, _encoding, callback) {
            totalChunks++;
            totalBytes += chunk.length;

            callback(null, chunk);
          },
        });

        await pipeline(audioStream, monitorStream, res, {
          signal: controller.signal,
        });

        console.log("Stream completed:", {
          musicId: streamMusicId,
          totalBytes,
          totalChunks,
          durationMs: Math.round(performance.now() - startedAt),
        });
      } catch (error) {
        console.log("Stream interrupted:", {
          musicId: streamMusicId,
          errorName: error instanceof Error ? error.name : "UnknownError",
          timedOut,
          aborted: controller.signal.aborted,
          headersSent: res.headersSent,
          destroyed: res.destroyed,
        });

        if (res.destroyed) {
          return;
        }

        if (timedOut && !res.headersSent) {
          res.removeHeader("Content-Length");
          res.removeHeader("Content-Type");
          res.removeHeader("Cache-Control");
          res.removeHeader("Content-Range");
          res.removeHeader("Accept-Ranges");

          return sendJson(res, 504, {
            error: "Upstream request timed out",
          });
        }

        if (controller.signal.aborted) {
          res.destroy();
          return;
        }

        if (!res.headersSent) {
          res.removeHeader("Content-Length");
          res.removeHeader("Content-Type");
          res.removeHeader("Cache-Control");

          return sendJson(res, 502, {
            error: "Unable to stream music",
          });
        }

        res.destroy();
      } finally {
        clearTimeout(timeout);

        res.off("close", onClose);

        if (!res.writableFinished) {
          controller.abort();
        }

        activeStreams.delete(controller);

        console.log("Stream cleanup:", {
          musicId: streamMusicId,
          activeStreams: activeStreams.size,
        });
      }

      return;
    }

    const musicMatch = pathname.match(/^\/music\/([a-zA-Z0-9_-]+)$/);

    const musicId = musicMatch?.[1];

    if (musicId) {
      const music = musicRepository.findById(userId, musicId);

      if (!music) {
        return sendJson(res, 404, {
          error: "Music Not Found",
        });
      }

      return sendJson(res, 200, toPublicMusic(music));
    }

    return sendJson(res, 404, {
      error: "Route Not Found",
    });
  }

  const server = createServer((req, res) => {
    void handleRequest(req, res).catch(() => {
      console.error("Unexpected HTTP request error");

      if (res.destroyed) {
        return;
      }

      if (!res.headersSent) {
        sendJson(res, 500, {
          error: "Internal Server Error",
        });

        return;
      }

      res.destroy();
    });
  });

  function abortActiveStreams(): void {
    for (const controller of activeStreams) {
      controller.abort();
    }
  }

  function getActiveStreamCount(): number {
    return activeStreams.size;
  }

  return {
    server,
    abortActiveStreams,
    getActiveStreamCount,
  };
}
