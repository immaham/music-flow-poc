import { createServer, type ServerResponse } from "node:http";

import type { MusicRepository } from "../repositories/music.repository.js";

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

export function createHttpServer(musicRepository: MusicRepository) {
  return createServer((req, res) => {
    const url = new URL(req.url ?? "/", "http://localhost");

    const pathname = url.pathname;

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
      return sendJson(res, 200, musicRepository.findAll());
    }

    const musicMatch = pathname.match(/^\/music\/([a-zA-Z0-9_-]+)$/);

    const musicId = musicMatch?.[1];

    if (musicId) {
      const music = musicRepository.findById(musicId);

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
  });
}
