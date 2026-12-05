import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { availableParallelism, cpus, platform, arch } from "node:os";
import { resolve } from "node:path";
import { performance } from "node:perf_hooks";
import { pathToFileURL } from "node:url";
import { isMainThread, parentPort, Worker } from "node:worker_threads";

let sequence = 0;
const root = resolve(process.env.CACHE_SOURCE_ROOT ?? ".");

if (!isMainThread) {
  const pending = new Map();
  globalThis.cacheHarnessRpc = (operation, ...args) => new Promise((accept, reject) => {
    const id = ++sequence;
    pending.set(id, { accept, reject });
    parentPort.postMessage({ id, operation, args });
  });
  registerHooks({
    resolve(name, context, next) {
      if (name === "server-only") return { url: "data:text/javascript,export {}", shortCircuit: true };
      if (name === "@upstash/redis") return {
        url: "data:text/javascript,export class Redis { constructor() { return new Proxy({}, { get: (_, name) => (...args) => globalThis.cacheHarnessRpc(name, ...args) }); } }",
        shortCircuit: true,
      };
      if (name.startsWith("@/")) return next(pathToFileURL(resolve(root, "src", name.slice(2) + ".ts")).href, context);
      return next(name, context);
    },
  });
  const cache = await import(pathToFileURL(resolve(root, "src/lib/metrics-cache.ts")));
  const { collectAuthorCommits } = await import(pathToFileURL(resolve(root, "src/lib/github-search.ts")));
  globalThis.fetch = async (_url, options) => {
    const { query } = JSON.parse(options.body);
    const version = await cacheHarnessRpc("upstream");
    const repositories = [{ repository: { nameWithOwner: "dev/repo" } }];
    const data = query.includes("CommitRepos")
      ? { user: { id: "author", year: { commitContributionsByRepository: repositories }, recent: { commitContributionsByRepository: [] } } }
      : { r0: { nameWithOwner: "dev/repo", defaultBranchRef: { target: { history: {
        nodes: Array.from({ length: version }, (_, i) => ({ oid: String(i), authoredDate: new Date().toISOString() })),
        pageInfo: { hasNextPage: false, endCursor: null },
      } } } } };
    return Response.json({ data });
  };
  parentPort.on("message", async ({ command, id, args, value, error }) => {
    if (!command) {
      const waiter = pending.get(id);
      pending.delete(id);
      if (error) waiter.reject(new Error(error));
      else waiter.accept(value);
      return;
    }
    try {
      const [scope = "dev", repo = "repo", bypass = false, mode] = args;
      const key = cache.metricsCacheKey(scope, "contributions", { repo });
      let result;
      if (command === "invalidate") result = await cache.invalidateUserMetricsCache(...args);
      const timeline = async (login) =>
        (await collectAuthorCommits(login, new Date().toISOString().slice(0, 10), "fixture")).items.length;
      if (command === "timeline") result = await timeline(scope);
      if (command === "backed") {
        result = await cache.withMetricsCache({ key, bypass, ttlSeconds: 300 }, () => timeline(repo));
      }
      if (command === "backed-paused") {
        result = await cache.withMetricsCache({ key, bypass, ttlSeconds: 300 }, async () => {
          await cacheHarnessRpc("upstream");
          return timeline(repo);
        });
      }
      if (command === "stats") result = cache.metricsCacheStats?.();
      if (command === "read") {
        const ttlSeconds = mode === "partial" ? 0 : 300;
        result = await cache.withMetricsCache({ key, bypass, ttlSeconds }, () =>
          cacheHarnessRpc("upstream", mode)
        );
      }
      parentPort.postMessage({ id, result });
    } catch (err) {
      parentPort.postMessage({ id, error: err.message });
    }
  });
  parentPort.postMessage({ ready: true });
} else {
  const iterations = Number(process.env.CACHE_BENCH_ITERATIONS ?? 25);
  const workers = [];
  const pending = new Map();
  const store = new Map();
  let upstream = 0, redis = 0, version = 100, outage = false, clock = 0;
  let upstreamDelay = 0, redisDelay = 0;
  const blocked = new Map();
  let observedMisses;
  let notifyWrongOwner;
  function observeMiss(worker, key) {
    if (!observedMisses || !key.includes(":stampede:")) return;
    observedMisses.workers.add(worker);
    if (observedMisses.workers.size === workers.length) observedMisses.done();
  }
  function get(key) {
    const hit = store.get(key);
    if (hit?.expires > clock) return hit.value;
    store.delete(key);
    return null;
  }
  function set(key, value, { nx, ex } = {}) {
    if (nx && get(key) !== null) return null;
    store.set(key, { value: structuredClone(value), expires: ex ? clock + ex * 1000 : Infinity });
    return "OK";
  }
  async function dispatch(worker, operation, args) {
    if (operation === "upstream") {
      upstream++;
      if (args[0] === "limited") throw new Error("Fixture GitHub 429");
      if (args[0] === "failed") throw new Error("Fixture GitHub failed");
      const observed = version;
      const barrier = blocked.get(worker);
      if (barrier) {
        blocked.delete(worker);
        barrier.entered();
        await barrier.wait;
      }
      if (upstreamDelay) await new Promise(r => setTimeout(r, upstreamDelay));
      return observed;
    }
    redis++;
    if (redisDelay) await new Promise(r => setTimeout(r, redisDelay));
    if (outage) throw new Error("fixture Redis unavailable");
    if (operation === "get") {
      if (get(args[0]) === null) observeMiss(worker, args[0]);
      return get(args[0]);
    }
    if (operation === "set") return set(...args);
    if (operation === "mget") return args.map(get);
    if (operation === "scan") return [0, [...store.keys()].filter(k => k.startsWith(args[1].match.slice(0, -1)))];
    if (operation === "del") return args.map(key => store.delete(key)).filter(Boolean).length;
    if (operation === "eval") {
      const [script, keys, params] = args;
      if (script.includes("metrics-generation")) {
        const current = get(keys[0]);
        if (current !== null) return current;
        set(keys[0], params[0], { ex: Number(params[1]) });
        return params[0];
      }
      if (script.includes("metrics-invalidate")) {
        keys.forEach((key, i) => set(key, params[i], { ex: Number(params.at(-1)) }));
        return keys.length;
      }
      if (script.includes("metrics-acquire")) {
        if (get(keys[0]) !== params[0]) return [-1];
        const entry = get(keys[2]);
        if (!entry) observeMiss(worker, keys[2]);
        if (entry && (params[4] === undefined || entry.expiresAt > params[4]) &&
            (params[3] === "read" || entry.writtenBy !== params[3]))
          return [2, JSON.stringify(entry)];
        return [set(keys[1], params[1], { nx: true, ex: Number(params[2]) }) ? 1 : 0];
      }
      if (script.includes("metrics-validate")) {
        return Number(get(keys[0]) === params[0] && get(keys[1]) === params[1]);
      }
      if (script.includes("metrics-release")) {
        const owner = get(keys[0]);
        if (owner === params[0]) return Number(store.delete(keys[0]));
        if (owner && notifyWrongOwner) notifyWrongOwner(keys[0]);
        return 0;
      }
      if (script.includes("metrics-source")) {
        if (get(keys[0]) !== params[0] || get(keys[1]) !== params[1]) return 0;
        set(keys[2], JSON.parse(params[2]), { ex: Number(params[3]) });
        return 1;
      }
      if (script.includes("metrics-publish")) {
        if (get(keys[0]) !== params[0] || get(keys[1]) !== params[1]) return 0;
        set(keys[2], JSON.parse(params[2]), { ex: Number(params[3]) });
        if (Number(params[5]) > 0) set(keys[3], JSON.parse(params[4]), { ex: Number(params[5]) });
        store.delete(keys[1]);
        return 1;
      }
    }
    throw new Error("Unsupported Redis operation " + operation);
  }
  async function start() {
    const worker = new Worker(new URL(import.meta.url), {
      env: { NODE_ENV: "production", UPSTASH_REDIS_REST_URL: "https://example.invalid", UPSTASH_REDIS_REST_TOKEN: "fixture", CACHE_SOURCE_ROOT: root },
      execArgv: ["--experimental-transform-types", "--disable-warning=ExperimentalWarning", "--disable-warning=MODULE_TYPELESS_PACKAGE_JSON"],
    });
    workers.push(worker);
    await new Promise((ready, reject) => {
      worker.once("error", reject);
      worker.on("message", async ({ id, operation, args, result, error, ready: started }) => {
        if (started) return ready();
        if (operation) {
          try { worker.postMessage({ id, value: await dispatch(worker, operation, args) }); }
          catch (err) { worker.postMessage({ id, error: err.message }); }
        } else {
          const waiter = pending.get(id);
          pending.delete(id);
          if (error) waiter.reject(new Error(error));
          else waiter.accept(result);
        }
      });
    });
    return worker;
  }
  function call(worker, command, ...args) {
    return new Promise((accept, reject) => {
      const id = ++sequence;
      pending.set(id, { accept, reject });
      worker.postMessage({ id, command, args });
    });
  }
  function pause(worker) {
    let entered, release;
    const waiting = new Promise(r => { entered = r; });
    const wait = new Promise(r => { release = r; });
    blocked.set(worker, { entered, wait });
    return { waiting, release };
  }
  try {
    await Promise.all(Array.from({ length: 4 }, start));
    const [a, b] = workers;
    version = 100;
    await call(a, "read", "cross");
    await call(b, "read", "cross");
    version = 120;
    await call(b, "invalidate", "cross");
    const cross = await call(a, "read", "cross");

    version = 100;
    const barrier = pause(a);
    const old = call(a, "read", "refill");
    await barrier.waiting;
    version = 120;
    await call(b, "invalidate", "refill");
    await call(b, "read", "refill");
    barrier.release();
    const late = await old;
    const refill = await call(workers[2], "read", "refill");

    const before = upstream;
    const gates = workers.map(pause);
    const allMissed = new Promise(done => { observedMisses = { workers: new Set(), done }; });
    const cold = workers.map(worker => call(worker, "read", "stampede"));
    const barrierTimeout = setTimeout(() => {
      throw new Error("Workers did not reach the cold-cache barrier");
    }, 5000);
    await allMissed;
    clearTimeout(barrierTimeout);
    observedMisses = undefined;
    gates.forEach(gate => gate.release());
    await Promise.all(cold);
    workers.forEach(worker => blocked.delete(worker));
    const stampede = upstream - before;

    version = 100;
    await call(a, "timeline", "timeline");
    version = 120;
    await call(b, "invalidate", "timeline");
    const timeline = await call(a, "timeline", "timeline");
    console.log(JSON.stringify({ cross, late, refill, stampede, timeline }));
    if (process.argv.includes("--assert")) {
      assert.deepEqual({ cross, late, refill, stampede, timeline },
        { cross: 120, late: 120, refill: 120, stampede: 1, timeline: 120 });
      version = 130;
      await call(a, "invalidate", "cross");
      await call(b, "invalidate", "cross");
      assert.equal(await call(a, "read", "cross", "another"), 130);
      assert.equal(await call(a, "read", "refill"), 120);
      // Expire A's lease in the model without expiring A's upstream work.
      version = 100;
      const expired = pause(a);
      const expiredRead = call(a, "read", "expired");
      await expired.waiting;
      clock += 35_000;
      version = 120;
      assert.equal(await call(b, "read", "expired"), 120);
      expired.release();
      assert.equal(await expiredRead, 120);

      // An expired worker cannot delete its successor's still-active lease.
      version = 100;
      const oldOwner = pause(a);
      const oldOwnerRead = call(a, "read", "ownership");
      await oldOwner.waiting;
      clock += 35_000;
      version = 120;
      const newOwner = pause(b);
      const newOwnerRead = call(b, "read", "ownership");
      await newOwner.waiting;
      const wrongOwner = new Promise(done => { notifyWrongOwner = done; });
      oldOwner.release();
      const successorLease = await wrongOwner;
      notifyWrongOwner = undefined;
      assert.ok(get(successorLease));
      newOwner.release();
      assert.equal(await newOwnerRead, 120);
      assert.equal(await oldOwnerRead, 120);

      // Non-cacheable responses and upstream errors must free the lease.
      assert.equal(await call(a, "read", "partial", "repo", false, "partial"), 120);
      version = 130;
      assert.equal(await call(b, "read", "partial"), 130);
      for (const mode of ["limited", "failed"]) {
        await assert.rejects(call(a, "read", mode, "repo", false, mode), /Fixture GitHub/);
        assert.equal(await call(b, "read", mode), 130);
      }

      // The delivery invalidates source, linked-account and combined-cache identities.
      await call(a, "read", "unrelated");
      await call(a, "read", "linked");
      await call(a, "read", "combined");
      version = 140;
      await call(b, "invalidate", "timeline", "linked", "combined");
      assert.equal(await call(a, "read", "linked"), 140);
      assert.equal(await call(a, "read", "combined"), 140);
      assert.equal(await call(a, "read", "unrelated"), 130);
      assert.equal(await call(a, "timeline", "timeline"), 140);

      // An invalidated outer account-ID metric cannot refill from old login-scoped data.
      version = 141;
      assert.equal(await call(a, "backed", "stable-id", "login"), 141);
      version = 142;
      await call(b, "invalidate", "login", "stable-id");
      assert.equal(await call(a, "backed", "stable-id", "login"), 142);

      // Exercise Redis TTL independently of the worker that filled its L1.
      version = 145;
      await call(a, "read", "ttl");
      clock += 301_000;
      version = 146;
      assert.equal(await call(b, "read", "ttl"), 146);
      // Redis retention can outlast the timestamp in an entry.
      const retained = [...store].find(([key]) =>
        key.includes(":metrics:ttl:contributions:")
      )[1];
      retained.value.expiresAt = Date.now() - 1;
      version = 147;
      assert.equal(await call(workers[2], "read", "ttl"), 147);

      // Simulate eviction/restart. The warm local value must become unreachable.
      store.clear();
      version = 140;
      assert.equal(await call(a, "read", "cross", "another"), 140);
      outage = true;
      version = 150;
      assert.equal(await call(a, "read", "cross", "another"), 150);
      outage = false;
      assert.equal(await call(b, "read", "cross", "another"), 140);

      await call(b, "timeline", "recover");
      outage = true;
      const recovery = pause(a);
      const degradedRead = call(a, "backed-paused", "recover-id", "recover");
      await recovery.waiting;
      version = 155;
      outage = false;
      recovery.release();
      assert.equal(await degradedRead, 155);
      assert.equal(await call(b, "timeline", "recover"), 150);
    }
    if (process.argv.includes("--slow")) {
      const slow = pause(a);
      const owner = call(a, "read", "slow");
      await slow.waiting;
      const started = performance.now();
      await assert.rejects(call(b, "read", "slow"), /fill timed out/);
      const waitedMs = Math.round(performance.now() - started);
      assert.ok(waitedMs >= 7_950 && waitedMs < 15_000, String(waitedMs));
      slow.release();
      assert.equal(await owner, version);
      assert.equal(await call(b, "read", "slow"), version);
      console.log(JSON.stringify({ slowContenderWaitMs: waitedMs }));
    }
    if (process.argv.includes("--bench")) {
      store.clear();
      console.log(JSON.stringify({ platform: platform(), arch: arch(), cpu: cpus()[0].model, parallelism: availableParallelism(), node: process.version, workers: workers.length, iterations }));
      upstreamDelay = 8;
      redisDelay = 1;
      for (const workload of ["warm", "cold", "invalidate", "outage"]) {
        for (const concurrency of [1, 10, 50, 100]) {
          let calls = 0, operations = 0, incorrectReads = 0, l1Hits = 0, l2Hits = 0;
          const cacheStats = async () => {
            const snapshots = await Promise.all(workers.map(worker => call(worker, "stats")));
            return snapshots.reduce((total, s) => ({ l1: total.l1 + (s?.l1 ?? 0), l2: total.l2 + (s?.l2 ?? 0) }), { l1: 0, l2: 0 });
          };
          const latencies = [];
          let elapsed = 0, maxRedisBytes = 0;
          for (let i = 0; i < iterations; i++) {
            const scope = `bench-${workload}-${concurrency}-${i}`;
            if (workload !== "cold") {
              version = 100;
              await Promise.all(workers.map(worker => call(worker, "read", scope)));
            }
            if (workload === "invalidate") await call(b, "invalidate", scope);
            version = workload === "warm" ? 100 : 120;
            outage = workload === "outage";
            const initialHits = await cacheStats();
            const initialCalls = upstream, initialOps = redis, start = performance.now();
            const results = await Promise.all(Array.from({ length: concurrency }, async (_, j) => {
              const started = performance.now();
              const value = await call(workers[j % workers.length], "read", scope);
              latencies.push(performance.now() - started);
              return value;
            }));
            elapsed += performance.now() - start;
            outage = false;
            const finalHits = await cacheStats();
            // Serialized key/value bytes only. Excludes Redis overhead and expired entries.
            const bytes = [...store].reduce((sum, [key, { value, expires }]) =>
              sum + (expires > clock ? Buffer.byteLength(key) + Buffer.byteLength(JSON.stringify(value)) : 0), 0);
            maxRedisBytes = Math.max(maxRedisBytes, bytes);
            l1Hits += finalHits.l1 - initialHits.l1;
            l2Hits += finalHits.l2 - initialHits.l2;
            calls += upstream - initialCalls;
            operations += redis - initialOps;
            incorrectReads += results.filter(n => n !== version).length;
          }
          latencies.sort((x, y) => x - y);
          const quantile = p => +latencies[Math.ceil(latencies.length * p) - 1].toFixed(2);
          console.log(JSON.stringify({ workload, concurrency, callsPerBatch: calls / iterations,
            redisPerRequest: +(operations / latencies.length).toFixed(2), incorrectReads,
            l1Hits, l2Hits, maxRedisBytes,
            requestsPerSecond: +(latencies.length / elapsed * 1000).toFixed(1),
            p50: quantile(.5), p95: quantile(.95), p99: quantile(.99) }));
        }
      }
    }
  } finally {
    await Promise.all(workers.map(worker => worker.terminate()));
  }
}
