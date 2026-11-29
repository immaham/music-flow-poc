# MusicFlow POC — Technical Limitations

## 1. Scope and validation status

MusicFlow is a local proof of concept for a private Telegram-backed music library. It demonstrates technical feasibility, not production readiness. Public deployment was intentionally deferred. The successor, FileFlow, will be developed separately.

## 2. Telegram storage and file retrieval

- Audio content is retrieved from Telegram rather than persisted in application-managed file storage.
- The standard cloud Bot API has a documented 20 MB download limit; larger-file support has not been validated.
- Telegram download URLs are temporary and contain bot credentials. They must remain server-side.
- Long-term file availability, retention and service availability are not guaranteed by this POC.
- Telegram API rate limits, upstream failures and network variability can affect playback.
- A local Bot API server and alternative storage strategies remain future feasibility studies.
- The bot receives files sent or forwarded to it; it does not automatically index users' Saved Messages.

## 3. Persistence and product functionality

- Music metadata, sessions, replay records and OIDC transaction state are stored in memory. Restarting the backend clears these records.
- There is no durable database, migration strategy, backup or disaster recovery process.
- Playlists, artist and album grouping, custom categories, advanced search and image management are outside the POC scope.
- Metadata quality depends on the information supplied by Telegram; normalization and editing are deferred.

## 4. Authentication and security

- Telegram Mini App authentication and browser OIDC authentication were implemented and tested locally.
- User-scoped resource access, session management and replay protection are covered by automated tests.
- In-memory session and replay state are not suitable for independent multi-instance deployments without additional coordination.
- Real-device cross-user isolation, independent security review, abuse prevention, comprehensive rate limiting and production secret management require further validation.
- Production TLS termination, proxy configuration, security headers and operational access controls remain deployment concerns.
- Private libraries must not expose Telegram credentials or unauthorized file content. Future features must preserve resource ownership checks.

## 5. Streaming and reliability

- Full and partial HTTP responses, seeking, cancellation and graceful shutdown were exercised during local development.
- One of 45 requests in the concurrent-stream test series was interrupted. The ten-stream retry completed successfully; the original failure's root cause was not established.
- Midstream upstream failure recovery, multi-range requests and inactivity timeout behavior require additional design and testing.
- Cancellation cleanup was observed for 51 intentional cancellations; this does not independently prove immediate termination of every upstream network operation.
- Background playback was manually validated on an iPhone using Telegram and Safari. Android, other browsers and force-closed applications were not validated.

## 6. Performance and scalability

- The largest tested workload was 20 concurrent streams on a local machine. This is not a production capacity limit or a supported-user guarantee.
- Concurrent tests used multiple connections under one authenticated session rather than independent real users.
- Resource monitoring sampled the Node.js process every two seconds; transient peaks may have been missed.
- The observed memory behavior is consistent with streaming, but does not establish the absence of memory leaks. Long-duration soak tests, heap profiling and production load tests are deferred.
- Byte counts verified transfer completeness in the successful tests, not cryptographic content integrity.
- The native HTTP backend was benchmarked locally; public proxy, frontend and deployment overhead were not included.

See [BENCHMARKS.md](BENCHMARKS.md) for the recorded measurements.

## 7. Infrastructure and operating costs

- No production VPS, production database or public service availability was validated.
- Avoiding application-managed audio storage does not eliminate bandwidth costs. Audio must travel from Telegram to the backend and from the backend to the client.
- Local interface measurements include protocol overhead and potentially unrelated traffic; they are not a provider billing measurement.
- Monitoring, alerting, deployment automation, backup procedures and incident response require production implementation.

## 8. Privacy, copyright and platform dependency

- Telegram is an external dependency whose API behavior, policies and limits may change.
- Users must have the necessary rights to the content they submit. The POC is intended for private library management, not unauthorized public distribution.
- Privacy notices, retention and deletion policies, and applicable platform and legal requirements must be reviewed before public release.
- Removing a library entry must not be represented as guaranteed deletion of all copies held by Telegram.

## 9. Handoff to FileFlow

The following are proposed requirements and engineering priorities for the successor, not implemented POC features:

| Area | Planned direction |
| --- | --- |
| Product | Music and image libraries in the first MVP; video and documents shown as Coming Soon |
| Architecture | Modular monolith with shared file-management capabilities and media-specific modules |
| Persistence | PostgreSQL and Prisma for durable metadata and ownership relationships |
| Music | Artist grouping, playlists, categories and search |
| Images | Gallery, previews and image organization; validate photo versus document handling |
| Security | Persistent or shared authentication state where required, authorization and abuse controls |
| Reliability | Failure handling, integration tests, soak tests and realistic multi-user load tests |
| Deployment | Docker, CI/CD, production monitoring and a VPS after MVP readiness |
| Business | Validate user demand and operating costs before introducing monetization |

Final architecture, feature boundaries and acceptance criteria will be established during FileFlow requirements engineering. Redis and other infrastructure components should be introduced only when justified by actual requirements.
