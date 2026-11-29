import type { IncomingMessage } from "node:http";

const MAX_BODY_SIZE = 32 * 1024;

export class RequestBodyError extends Error {
  constructor(
    public readonly statusCode: number,
    message: string,
  ) {
    super(message);
    this.name = "RequestBodyError";
  }
}

export async function readJsonBody(req: IncomingMessage): Promise<unknown> {
  const contentType = req.headers["content-type"]
    ?.split(";")[0]
    ?.trim()
    .toLowerCase();

  if (contentType !== "application/json") {
    throw new RequestBodyError(415, "Unsupported Media Type");
  }

  const contentLength = Number(req.headers["content-length"]);

  if (contentLength > MAX_BODY_SIZE) {
    throw new RequestBodyError(413, "Payload Too Large");
  }

  const chunks: Buffer[] = [];
  let totalBytes = 0;

  for await (const chunk of req.iterator({
    destroyOnReturn: false,
  })) {
    const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);

    totalBytes += buffer.length;

    if (totalBytes > MAX_BODY_SIZE) {
      throw new RequestBodyError(413, "Payload Too Large");
    }

    chunks.push(buffer);
  }

  try {
    return JSON.parse(Buffer.concat(chunks).toString("utf8"));
  } catch {
    throw new RequestBodyError(400, "Invalid JSON");
  }
}
