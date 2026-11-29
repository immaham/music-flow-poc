# MusicFlow — Proof of Concept

A Telegram-powered personal music library with a web audio player, built to validate the feasibility of using Telegram-hosted audio without maintaining a separate application-managed media store.

**Status:** Local proof of concept. Not production-ready. Public deployment is intentionally out of scope.

## Objectives

- Receive audio through a Telegram bot and extract its metadata.
- Retrieve and stream Telegram-hosted audio without saving media files to application-managed disk storage.
- Support HTTP Range requests, seeking, cancellation and graceful shutdown.
- Provide private, user-scoped music libraries in a Telegram Mini App and standalone browser.
- Validate background playback, concurrent streaming and resource usage under local test conditions.

## Features

- Telegram audio ingestion and metadata extraction
- In-memory, user-scoped music repository
- Audio streaming and HTTP Range support
- Next.js music library and audio player
- Telegram Mini App authentication with validated init data
- Browser authentication using Telegram OpenID Connect and PKCE
- Cookie-based sessions, replay protection and resource ownership checks
- Media Session integration and system playback controls
- Stream cancellation, graceful shutdown and optional runtime resource monitoring

## Architecture

```mermaid
flowchart TD
    U[User] --> B[Telegram Bot]
    U --> W[Next.js Web App / Mini App]
    B --> R[In-memory Music Repository]
    W --> H[Node.js HTTP API]
    H --> A[Authentication and Sessions]
    H --> R
    H --> S[Music Streaming Service]
    S --> T[Telegram Bot API]
    T --> S
    S --> H
```

The application stores metadata and Telegram file identifiers in memory. Audio is retrieved from Telegram and streamed through the backend. Telegram download URLs and bot credentials are not intentionally exposed to clients. The frontend proxies API requests to the local backend.

## Technology Stack

| Layer | Technology |
| --- | --- |
| Backend | Node.js, TypeScript, native HTTP server |
| Telegram integration | grammY, Telegram Bot API |
| Authentication | Telegram Mini App init data, OIDC, jose, PKCE |
| Frontend | Next.js, React, TypeScript, Tailwind CSS |
| Metadata storage | In-memory repository |
| Testing | Node.js test runner, tsx |
| Monitoring | Node.js process metrics and active stream tracking |

## Project Structure

```text
music-flow-poc/
├── src/
│   ├── auth/
│   ├── dto/
│   ├── http/
│   ├── mappers/
│   ├── monitoring/
│   ├── repositories/
│   ├── services/
│   ├── types/
│   └── index.ts
├── tests/
│   ├── auth/
│   └── http/
├── web/
│   └── src/
│       ├── app/
│       ├── lib/
│       └── types/
├── .env.example
└── package.json
```

## Local Setup

Use a Node.js version compatible with the installed dependencies. Node.js 20.19.0 was used during POC testing; use a supported runtime for future production work.

```bash
git clone https://github.com/immaham/music-flow-poc.git
cd music-flow-poc
npm ci
cp .env.example .env
cd web
npm ci
cd ..
```

Configure the root `.env` file:

| Variable | Purpose |
| --- | --- |
| `BOT_TOKEN` | Telegram bot token from BotFather |
| `TELEGRAM_CLIENT_ID` | Telegram OIDC client ID |
| `TELEGRAM_CLIENT_SECRET` | Telegram OIDC client secret |
| `APP_URL` | HTTPS origin used by the web app and OIDC callback |
| `RESOURCE_MONITOR` | Optional; set to `true` to enable periodic process metrics |

Register the exact browser callback URL in the Telegram OIDC configuration: `https://YOUR_HOST/api/auth/browser/callback`. Configure the bot's Mini App menu URL to the same HTTPS application origin. Never commit the populated `.env` file.

Start the backend in one terminal:

```bash
npm run dev
```

Start the frontend in another terminal:

```bash
cd web
npm run dev
```

The backend listens on `127.0.0.1:3001`; the frontend normally uses port `3000`. For real Telegram authentication, expose the frontend through an HTTPS tunnel and set `APP_URL` accordingly. A tunnel is for temporary local testing, not production deployment. Restart the backend after changing environment variables.

Open the bot, send an audio message in a private chat, authenticate in the web app and refresh the library. Metadata and sessions are lost when the backend restarts.

## API Overview

| Method | Backend route | Purpose |
| --- | --- | --- |
| GET | `/health` | Health check |
| POST | `/auth/telegram` | Mini App authentication |
| GET | `/auth/browser/login` | Start browser OIDC login |
| GET | `/auth/browser/callback` | Complete browser OIDC login |
| GET | `/auth/me` | Current authenticated user |
| POST | `/auth/logout` | Revoke current session |
| GET | `/music` | List the user's music |
| GET | `/music/:id` | Retrieve owned music metadata |
| GET | `/music/:id/stream` | Stream owned audio |

The frontend exposes music and authentication routes through the `/api` prefix. Music endpoints require an authenticated session.

## Verification

From the repository root:

```bash
npm run typecheck
npm run build
npm test
```

Frontend checks:

```bash
cd web
npx tsc --noEmit
npm run lint
npm run build
```

The final backend implementation passed 70 automated tests, primarily covering authentication, session management, replay protection and HTTP authorization. Streaming and playback were also evaluated through manual integration and workload tests.

## Runtime Monitoring

```bash
npm run build
RESOURCE_MONITOR=true npm start
```

The optional monitor reports process RSS, heap usage, external memory, array buffers, CPU utilization and active streams at two-second intervals. Sampled metrics do not capture every transient peak.

## POC Results

- Full and partial audio delivery and seeking validated locally.
- Up to 20 concurrent full-file streams completed in a local workload test.
- Five concurrent rate-limited clients completed successfully.
- 51 intentional stream cancellations were cleaned up, followed by successful recovery.
- One interrupted transfer occurred in an initial ten-stream test; all ten completed on retry.
- Background playback and system media controls were manually validated on an iPhone using Telegram and Safari.

These results establish limited local feasibility, not production capacity, an availability guarantee or proof of absence of memory leaks.

## Limitations

- Metadata, sessions and authentication transaction state are in memory.
- Telegram-hosted file availability is an external dependency, not a permanent storage guarantee.
- The cloud Bot API imposes file download limits (20 MB at the time of POC development).
- Network throughput, upstream reliability and public egress costs remain important constraints.
- No production deployment, long-duration soak test or independent multi-device capacity validation has been completed.
- Android and broader browser compatibility remain unverified.
- Playlists, artist categorization, image libraries and persistent metadata are outside this POC's scope.
- Users must have the rights to store and access their media; this project is not intended for unauthorized distribution.

## Next Project: FileFlow

FileFlow is planned as a separate, production-oriented personal file management platform. Its initial scope includes music and image libraries, persistent metadata, categorization, playlists and search. Video and document support are planned for later versions.

The POC serves as a technical reference rather than the production codebase.
