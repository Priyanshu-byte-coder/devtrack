# Distributed metrics cache

At baseline commit `636363b38d54e9fe1e3d842c69fe39221010120d`, a push handler cleared its own process-local memory, scanned Redis and deleted matching metric keys. Another worker could still serve its memory copy. An in-flight fill could publish after deletion. The commit timeline and GitHub HTTP response caches could also outlive invalidation. [Baseline L1 read](https://github.com/Priyanshu-byte-coder/devtrack/blob/636363b38d54e9fe1e3d842c69fe39221010120d/src/lib/metrics-cache.ts#L190) · [Baseline publication](https://github.com/Priyanshu-byte-coder/devtrack/blob/636363b38d54e9fe1e3d842c69fe39221010120d/src/lib/metrics-cache.ts#L284) · [Baseline timeline](https://github.com/Priyanshu-byte-coder/devtrack/blob/636363b38d54e9fe1e3d842c69fe39221010120d/src/lib/github-search.ts#L222)

~~~mermaid
flowchart LR
  Push["GitHub push"] --> B["Webhook on worker B"]
  B --> Delete["Delete B's L1 and scan Redis"]
  A["Metric request on worker A"] --> L1["A's unmodified L1"]
  L1 -->|miss| Memo["Local flight and unversioned source caches"]
  Memo --> Set["Unconditional Redis SET"]
  Delete -. "can race with" .-> Set
~~~

~~~mermaid
flowchart LR
  Push["GitHub push"] --> Bump["Advance login, account and app-user generations"]
  Read["Metric request"] --> Verify["Verify generation on Redis primary"]
  Verify --> L1["Versioned worker L1"]
  L1 -->|miss| Claim["Atomically read L2 or claim lease"]
  Claim -->|owner| Load["Versioned timeline and HTTP reads"]
  Claim -->|contended| Retry["Bounded polling with jitter"]
  Retry --> Claim
  Load --> Publish["Publish if generation and owner still match"]
  Publish -->|superseded| Verify
  Publish --> Result["Metric response"]
~~~

## Guarantees and trade-offs

Versioned keys isolate old generations and preserve the existing repository, date and account parameters. They still require a way to discover the active generation. Short-lived local generation metadata would eliminate many warm Redis calls and would deliberately allow stale reads for the verification interval. Notifications would reduce those calls as well, but request-scoped workers would still need generation checks after reconnects or missed messages. This implementation uses a primary generation check on every relevant request so the read boundary is explicit.

- A scoped request beginning after a successful invalidation checks the shared generation before reading L1 or joining local in-flight work. With a common Redis primary and no backend rollback, it cannot use a pre-invalidation generation. Responses already in progress and GitHub's own indexing are outside that boundary. Ordinary write-capable EVAL avoids replica-only generation reads. [Upstash write routing](https://upstash.com/docs/common/concepts/global-replication) · [Lua on Upstash](https://upstash.com/blog/lua-scripting-on-upstash-redis-atomic-operations-over-http)
- Atomic Lua claims and publication verify generation and ownership. A superseded loader cannot populate L1 or return its rejected result as fresh. It reloads or retries within three attempts. Contenders use an eight-second polling budget plus any command already in progress. A 25-second owner-token lease bounds recovery from worker loss. Slow or crashed workers can cause retries and duplicate upstream execution. The publication fence still applies.
- Random generations prevent missing metadata from reviving older keys. Metadata expires after seven days, the longest existing scoped metric TTL. Existing metric TTLs manage value cleanup. The L1 capacity remains 500 entries. Invalidation is constant work per identity. A warm read adds one shared command. Publication is constant Redis command work and serialization linear in payload size. Shared storage scales with active scopes and overlapping value generations.
- The webhook advances the normalized login, GitHub account ID, and application user ID together. The application ID covers cached combined weekly summaries. Other combined views merge independently versioned account results. This is not a transactional snapshot across accounts.
- The timeline is scoped to login, hashed credential and date, with its existing five-minute TTL and one-minute refresh reuse window. Timelines above 256 KiB remain local. Scoped GitHub HTTP responses are partitioned by generation and logical lease domain and fenced on write. This can reduce HTTP cache reuse between distinct metrics. Timeline consumers still share the timeline. Unscoped settings, leaderboard, cooldowns and unrelated GitHub HTTP caches retain their behavior. Current MGET callers read unscoped snapshots or cooldown buckets. The compare route still uses the legacy direct cache API and overlaps open PR #4186.
- Without Redis configured, the boundary is process-local. On Redis read or claim failure, scoped work fetches uncached and skips scoped HTTP response publication. Degraded work coalesces locally and permits at most eight concurrent loads per process. This is not a global outage traffic limit. Ambiguous publication errors surface to the caller. Failed webhook invalidation returns 503 and allows the same delivery ID to retry on the same worker. A missed delivery still requires redelivery or TTL expiry. A Redis failover that rolls back acknowledged data is outside the consistency guarantee.
- `metricsCacheStats()` exposes process counters for tier hits, misses, local coalescing, lease contention and acquisition, invalidations, rejected writes and fallback. The counters use no account labels or credentials. The benchmark measures upstream calls and modeled Redis operations without adding a collector.

## Reproduction

Use Node 22.22.3 or a compatible Node release with TypeScript transformation and synchronous module hooks. The harness uses independent worker threads, a shared Redis model and mocked GitHub. It makes no external requests.

~~~sh
baseline=$(mktemp -d)
git archive 636363b38d54e9fe1e3d842c69fe39221010120d | tar -x -C "$baseline"
CACHE_SOURCE_ROOT="$baseline" node test/distributed-cache.mjs --assert  # expected failure
node test/distributed-cache.mjs --assert
CACHE_SOURCE_ROOT="$baseline" node test/distributed-cache.mjs --bench
node test/distributed-cache.mjs --bench
~~~

In a disposable checkout with the frozen dependencies available:

~~~sh
pnpm exec vitest run test/metrics-cache.test.ts test/github-commit-timeline.test.ts test/github-request.test.ts test/github-webhook.test.ts test/webhook-response-shape.test.ts test/weekly-summary-combined.test.ts
pnpm run type-check
pnpm run lint
~~~

The baseline returned 100 for the cross-worker read, the resumed old request, the later independent read, and the timeline read. It made four upstream calls for one cold key. The updated run returned 120 for all four reads and made one cold-key call. Additional assertions cover simulated lease expiry and late publication, account isolation, compound invalidation, nested timeline and HTTP caches, non-cacheable results, upstream errors, TTL, missing metadata and Redis read failures.

## Benchmark

Measured on an Apple M1 Pro (darwin arm64, 8 available cores), Node v22.22.3, with 4 independent workers and 25 batches per cell. The coordinator injected 1 ms per modeled Redis command and 8 ms per upstream call. Metrics include worker messaging and scheduling. Preparation and invalidation itself are outside the timed request window.

Each result cell is baseline → updated. Latency is p50/p95/p99 in milliseconds. Outage rows count old fixture reads as incorrect because Redis cannot verify them. Their baseline throughput measures serving warm old data.

| Workload | Requests | Upstream calls per batch | Redis ops per request | Incorrect reads | Latency | Requests/s |
|---|---:|---:|---:|---:|---|---:|
| warm | 1 | 0 → 0 | 0 → 1 | 0 → 0 | 0.06/0.1/0.14 → 1.45/3.58/16.01 | 14476 → 417.5 |
| warm | 10 | 0 → 0 | 0 → 1 | 0 → 0 | 0.22/1.44/4.78 → 2.47/7.37/8.28 | 16598.7 → 2927 |
| warm | 50 | 0 → 0 | 0 → 1 | 0 → 0 | 0.6/2.46/2.73 → 3.24/7.83/9.27 | 40399.2 → 10797 |
| warm | 100 | 0 → 0 | 0 → 1 | 0 → 0 | 0.36/3.6/4.48 → 4.75/8.96/10.36 | 94016.9 → 17116.3 |
| cold | 1 | 1 → 1 | 2 → 3 | 0 → 0 | 12.47/17.56/17.77 → 12.98/18.09/24.58 | 75.7 → 71.2 |
| cold | 10 | 4 → 1 | 0.8 → 1.82 | 0 → 0 | 13.37/24.67/46.22 → 15.83/30.44/47.45 | 648.5 → 433.8 |
| cold | 50 | 4 → 1 | 0.16 → 1.17 | 0 → 0 | 13.98/16.14/25.74 → 18.4/39.48/50.57 | 3412.6 → 1894 |
| cold | 100 | 4 → 1 | 0.08 → 1.08 | 0 → 0 | 14.3/16.94/18.24 → 19.1/26.12/40.25 | 6694 → 4111.7 |
| invalidate | 1 | 0 → 1 | 0 → 3 | 25 → 0 | 0.08/1.31/1.52 → 15.31/18.03/20.49 | 4792.6 → 65.6 |
| invalidate | 10 | 1 → 1 | 0.2 → 1.87 | 175 → 0 | 0.34/16.12/20.49 → 18.52/48.14/50.46 | 717.6 → 315.6 |
| invalidate | 50 | 1 → 1 | 0.04 → 1.17 | 925 → 0 | 0.49/13.93/16.48 → 19.64/42.26/49.49 | 3839.1 → 1567.7 |
| invalidate | 100 | 1 → 1 | 0.02 → 1.09 | 1875 → 0 | 1.97/15.83/18.71 → 19.17/47.46/51.95 | 6714.7 → 3100.5 |
| outage | 1 | 0 → 1 | 0 → 1 | 25 → 0 | 0.1/0.45/1.06 → 10.52/15.37/19.45 | 6019.7 → 86.9 |
| outage | 10 | 0 → 4 | 0 → 1 | 250 → 0 | 0.19/2.45/4.18 → 11.95/15.51/16.23 | 16451.5 → 798.7 |
| outage | 50 | 0 → 4 | 0 → 1 | 1250 → 0 | 0.26/3.81/10.17 → 13.22/16.3/17.97 | 37041.3 → 3568.7 |
| outage | 100 | 0 → 4 | 0 → 1 | 2500 → 0 | 1.09/5.37/8 → 12.25/20.58/20.93 | 37633.9 → 6899.9 |

- At concurrency 100, warm resolved 2500 flights from L1 and 0 from L2 over 25 batches. Local coalesced followers are separate from tier resolutions.
- At concurrency 100, cold resolved 0 flights from L1 and 75 from L2 over 25 batches. Local coalesced followers are separate from tier resolutions.
- At concurrency 100, invalidate resolved 0 flights from L1 and 75 from L2 over 25 batches. Local coalesced followers are separate from tier resolutions.
- At concurrency 100, outage resolved 0 flights from L1 and 0 from L2 over 25 batches. Local coalesced followers are separate from tier resolutions.

Peak cumulative modeled Redis key and serialized value bytes across the workload were 19,650 before and 140,240 after. This includes metadata and retained obsolete values and excludes Redis allocator overhead, replica storage and worker memory. The baseline has no tier counters. A fake Redis clock advanced 35 seconds to test lease recovery while an old loader was paused. That verifies fencing and reacquisition after expiry, without measuring real crash recovery latency.

These measurements do not establish hosted Upstash latency, Lua execution cost, production hit ratios, real Redis memory usage, or GitHub quota impact. Docker was unavailable. The sandboxed frozen install failed resolving the npm registry. Automatic approval separately rejected the lifecycle-disabled install in the disposable checkout. Repository Vitest, type checking and lint remain unverified. The dependency-free harness, TypeScript syntax transformation and Git whitespace checks passed.

## Final verification

The final pass used fork commit `cead307` and upstream main `dbf438e591cbb0ad4a9367739053a60e88db766e`. The upstream diff applied cleanly to a disposable archive of the fork. The full modeled regression suite and the slow-loader case passed against the combined source tree.

| Check | Status | Evidence |
|---|---|---|
| Docker and isolated Redis | PASS | Docker 29.7.2 ran the cached Redis 7.4.12 image with networking disabled, a Unix socket, and no persistent data. |
| Node and pnpm | FAIL | Node 22.22.3 satisfies the Node 22 pin and engine range. The installed pnpm is 12.8.1, while the project pins 11.13.1. |
| Isolated frozen install | FAIL | Lifecycle scripts were disabled and the tool and package directories were isolated. The sandbox could not resolve the npm registry during pinned pnpm bootstrap. |
| Actual Lua execution | PASS | Redis CLI ran the exact source scripts. Assertions covered shared-hit expiry, value and stale publication, compound invalidation, rejected stale writers, lease expiry, successor ownership, and generation expiry with an old value still retained. |
| Pinned Upstash SDK | NOT VERIFIED | The lockfile pins 1.41.1. Redis CLI verifies Redis behavior. It does not exercise the SDK or hosted Upstash transport, routing, or reply decoding. |
| Vitest | NOT VERIFIED | The isolated install did not complete. |
| Full TypeScript and ESLint | NOT VERIFIED | The isolated install did not complete. |
| Expiration, publication, nested invalidation and recovery | PASS | Real Redis covered expiration and publication fences. The four-worker model covered nested invalidation and outage recovery. Full application outage recovery against real Redis remains unverified. |
| Slow GitHub request | PASS | The modeled GitHub owner remained blocked while its contender timed out after 8,001 ms. The owner then published successfully, and the contender's next read hit the cache. |
| Latest upstream | PASS | Clean isolated patch application and modeled regression pass. Dependency-backed checks remain pending. |
| Complete regression and benchmark harness | PASS | Four workers, 25 batches per cell, all 16 cells, zero incorrect fixture reads. |
| Technical report | PASS | Results recorded here. |

At concurrency 100, modeled p95 was 5.73 ms warm, 37.65 ms cold, 44.93 ms after invalidation, and 13.43 ms during outage. Modeled Redis commands per request were 1.00, 1.08, 1.08, and 1.00 respectively. Peak serialized key and value size was 140,240 bytes. The Redis CLI fixture was a correctness check and produced no Redis latency benchmark.

The modeled slow-loader case is available via `node test/distributed-cache.mjs --assert --slow`. PR readiness remains pending dependency-backed checks and a pinned SDK integration check.

## Verification follow-up

The manually installed archive matched the production source at `7ee0cf3`. Its only tracked differences were this report and the modeled harness. The manual archive already included all three production correctness fixes from `cead307`. The isolated verification used a fresh archive of `7ee0cf3` and reused the dependencies from the manual frozen install. The user verified pnpm 11.13.1 and installation with lifecycle scripts disabled.

The pinned `@upstash/redis` 1.41.1 SDK passed on Node 22.22.3 against Redis 7.4.12 through a disposable loopback REST adapter. The adapter forwarded SDK commands to Redis over RESP and returned REST envelopes with the requested encoding. Checks covered SDK auto-pipelining, Lua generation and invalidation, numeric and mixed-array responses, UTF-8 JSON round trips, fresh and stale publication, source publication, and the real `withMetricsCache` entry point before and after invalidation. Hosted Upstash routing, replication lag, and failover behavior remain unverified.

The seven targeted Vitest files passed all 82 tests. The additional CI analytics fixture now calls through to the loader in its mocked cache, because commit timelines also use that cache interface. The modeled benchmark and regression harness completed all 16 workload cells with zero incorrect reads. Its slow-load contender failed after 8,006 ms and the owner subsequently published. An eight-second contention budget can expire while a healthy owner is still running. The 25-second lease permits another owner to take over once it expires, and the publication fence rejects the former owner. This leaves room for duplicate upstream work after expiry. Requests arriving before a crashed owner's lease expires can time out before takeover. Redis command time can extend the observed wait beyond the nominal polling budget.

The change spans the cache protocol, its webhook and GitHub integrations, tests, and this report. The primary check on warm reads and retained obsolete generations are explicit latency and memory costs. The fixture fix changes only test behavior. The tracked diff contains no environment files, dependency trees, or private key files, and a scan of added lines found no common private-key, GitHub-token, or credential-bearing URL patterns. Live REST verification used a fixture token and the temporary Redis container was stopped after the run.

Full TypeScript checking and ESLint both exited 0 on Node 22.22.3. The final full Vitest run exited 1 with 3,455 passing and four failing tests across 292 files. All four failures, two in Jira credentials and two in repository analytics validation, also reproduced on the pre-cache baseline `636363b` using the same dependency installation. The cache change is ready for review. A green full-suite requirement remains blocked by those baseline failures, and this verification makes no hosted Upstash compatibility claim.

## Reproduce the local Redis and SDK checks

Use Node 22, the pinned pnpm version, Python 3, and Docker. From the repository root:

~~~sh
pnpm install --frozen-lockfile --ignore-scripts
docker pull redis:7.4.12-bookworm
sh test/fixtures/redis-rest/run.sh

pnpm exec vitest run test/ci-metrics.test.ts test/metrics-cache.test.ts \
  test/github-commit-timeline.test.ts test/github-request.test.ts \
  test/github-webhook.test.ts test/webhook-response-shape.test.ts \
  test/weekly-summary-combined.test.ts
pnpm exec vitest run
pnpm exec tsc --noEmit --incremental false
pnpm exec eslint src
node test/distributed-cache.mjs --assert --slow --bench
~~~

The Redis command uses the cached image, starts disposable Redis and an HTTP adapter on random loopback ports, and cleans up on exit. It loads the Lua scripts directly from the source file and verifies the pinned SDK version before sending commands. Assertions cover publication and decoding, source fencing, successor ownership after real Redis lease expiration, and regeneration after metadata expiration. The adapter implements the small portion of the Redis REST protocol exercised by these checks. Hosted Upstash replication, routing, and failover still require separate verification.

The modeled baseline comparison above folds together protocol behavior, simulated network delay, and worker scheduling. At concurrency 100 its cold batches reduced the number of upstream calls from four to one. Warm reads added one Redis operation per request and p95 increased from 3.60 ms to 8.96 ms in that comparison. These timings establish the measured trade-off in the model. The local Redis and SDK checks measure correctness.
