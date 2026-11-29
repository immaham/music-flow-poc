# MusicFlow POC — Benchmark Report

## Scope and methodology

Local development-machine measurements, November 2026. Node.js v20.19.0, native HTTP backend, Telegram upstream, curl clients. Resource monitor samples every two seconds. The main workload used one authenticated session and one 16,989,508-byte audio file (16.20 MiB). These are recorded POC observations, not production capacity guarantees. Hardware specifications and raw logs are not bundled with this report.

## Streaming results

| Scenario | Full transfers | Wall time (s) | Aggregate payload rate (Mbps) | Peak sampled RSS (MiB) |
|---|---:|---:|---:|---:|
| Single stream | 1/1 | 17.14 | 7.93 | 78.63 |
| Five concurrent | 5/5 | 23.98 | 28.34 | 68.55 |
| Ten concurrent, initial | 9/10 | 99.99 | 13.04 | 71.45 |
| Ten concurrent, retry | 10/10 | 38.91 | 34.93 | 78.83 |
| Twenty concurrent | 20/20 | 96.90 | 28.05 | 89.59 |
| Single slow client | 1/1 | 129.31 | 1.05 | 82.43 |
| Five slow clients | 5/5 | 129.56 | 5.24 | 69.57 |
| Post-stress recovery | 1/1 | 10.82 | 12.56 | 69.35 |

Aggregate rate is delivered payload divided by elapsed workload time (decimal Mbps). The single-stream timing is from backend logs; concurrent and slow-client timings are from curl. Slow clients were limited to 128 KiB/s. Peak RSS is sampled during the relevant workload, not a continuous high-water mark.

The initial ten-client run included one incomplete HTTP 200 transfer: 10,075,865 bytes received, curl exit 18, backend TypeError. The root cause was not established. All ten transfers succeeded on retry; this does not eliminate the reliability issue. Across the four concurrent full-speed runs, 44 of 45 requests completed with the expected byte count.

## Resource observations

| Scenario | Before RSS | Peak active RSS | Final RSS | Peak heap used | Peak ArrayBuffers | Peak CPU (%) |
|---|---:|---:|---:|---:|---:|---:|
| Single stream | 54.90 | 78.63 | 78.37 | 12.12 | 2.40 | 7.00 |
| Five concurrent | 62.55 | 68.55 | 67.52 | 13.58 | 3.45 | 10.28 |
| Ten concurrent, initial | 66.05 | 71.45 | 69.88 | 14.17 | 3.42 | 6.12 |
| Ten concurrent, retry | 69.01 | 78.83 | 75.01 | 15.30 | 6.45 | 7.67 |
| Twenty concurrent | 74.64 | 89.59 | 81.42 | 16.34 | 11.83 | 11.61 |
| Single slow client | 81.03 | 82.43 | 71.23 | 14.25 | 4.37 | 1.42 |
| Five slow clients | 64.29 | 69.57 | 68.68 | 14.54 | 5.02 | 6.04 |

Memory values are MiB. Final samples were taken after workloads ended, with varying idle intervals. CPU is process CPU usage relative to elapsed wall time, not total machine utilization. ArrayBuffers are included in external memory. Separate OS idle baseline: RSS 36.79–36.86 MiB over 25 seconds, displayed CPU 0.0%. Instrumented idle and OS baseline are not directly comparable.

The sampled memory behavior is consistent with streaming and backpressure rather than buffering every complete file. It does not establish absence of leaks. RSS retention, garbage collection, native allocation and transient peaks require further investigation.

## Cancellation and recovery

| Scenario | Intentional cancellations | Result |
|---|---:|---|
| Single client disconnect | 1 | AbortError; cleanup to zero active streams |
| Sequential cancellation | 30 | All cleaned up |
| Concurrent cancellation | 20 | All cleaned up |

All 51 intentional client cancellations returned curl exit 28 as expected from configured time limits. Backend logs recorded aborts and cleanup. Upstream network termination was not independently measured. A subsequent full transfer succeeded in 10.82 seconds. Repeated cancellation RSS: 67.92 MiB before, 71.41 MiB peak, 70.35 MiB final. Concurrent cancellation RSS: 68.56 MiB before, 76.43 MiB active peak, 75.20 MiB final.

## Bandwidth and cost model

One successful local transfer delivered 16,989,508 bytes in 24.17 seconds. Interface counter deltas: physical en1 RX 18,848,909 bytes, TX 773,894; tunnel utun4 RX 18,735,187, TX 373,183; loopback RX and TX each 35,659,895. Counters include unrelated traffic and overlapping network layers; do not sum them. This was not a public-server egress measurement.

Illustrative model: 8 MB average audio, 20 full plays per daily active user, 30 days, no server cache. Decimal units; payload only.

| DAU | Monthly ingress | Monthly egress |
|---:|---:|---:|
| 10 | 48 GB | 48 GB |
| 100 | 480 GB | 480 GB |
| 500 | 2.4 TB | 2.4 TB |
| 1,000 | 4.8 TB | 4.8 TB |
| 5,000 | 24 TB | 24 TB |
| 10,000 | 48 TB | 48 TB |

Actual cost depends on provider allowances, metering, partial plays, retries, caching, protocol overhead and other traffic. Telegram storage does not eliminate server bandwidth costs.

## Functional verification

- Backend typecheck and build passed; 70 automated tests passed (including test-runner parent entries).
- 25 manual playback checks passed on one iPhone across Telegram Mini App and Safari, including background playback and system media controls.
- Authentication, session isolation and browser OIDC were exercised; independent real-user concurrency was not benchmarked.

## Conclusion and limitations

The POC demonstrated local feasibility of authenticated audio streaming, range requests, slow-client handling, cancellation and recovery. No public deployment or production load validation was performed. Tests used a single session, byte-count verification rather than cryptographic integrity checks, short workloads and sampled metrics. No sustained soak test, heap profiling, independent-user load test or production SLO validation was performed. Telegram/network variability remains a risk. Further validation belongs to FileFlow.
