import {
  createServer,
  type IncomingMessage,
  type ServerResponse,
} from "node:http";

import { Readable, Transform } from "node:stream";
import { pipeline } from "node:stream/promises";

import type { MusicStreamService } from "../services/music-stream.service.js";
import type { MusicRepository } from "../repositories/music.repository.js";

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
) {
  const activeStreams = new Set<AbortController>();

  async function handleRequest(
    req: IncomingMessage,
    res: ServerResponse,
  ): Promise<void> {
    const url = new URL(req.url ?? "/", "http://localhost");

    const pathname = url.pathname;

    const userId = 0;

    if (pathname === "/music" || pathname.startsWith("/music/")) {
      return sendJson(res, 401, {
        error: "Authentication Required",
      });
    }

    if (req.method !== "GET") {
      res.setHeader("Allow", "GET");

      return sendJson(res, 405, {
        error: "Method Not Allowed",
      });
    }

    if (pathname === "/health") {
      return sendJson(res, 200, {
        status: "ok",
      });
    }

    if (pathname === "/music") {
      return sendJson(res, 200, musicRepository.findAll(userId));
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

      return sendJson(res, 200, music);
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
