import assert from "node:assert/strict";
import test from "node:test";

import {
  getUpstashConfig,
  upstashRateLimitFixedWindow,
  upstashReleaseLock,
  upstashTryAcquireLock,
} from "../src/lib/upstash-rest.ts";

test("getUpstashConfig returns null when env is missing", () => {
  delete process.env.UPSTASH_REDIS_REST_URL;
  delete process.env.UPSTASH_REDIS_REST_TOKEN;
  assert.equal(getUpstashConfig(), null);
});

test("upstashRateLimitFixedWindow evaluates an atomic Lua script for expiry", async () => {
  process.env.UPSTASH_REDIS_REST_URL = "https://example.upstash.io";
  process.env.UPSTASH_REDIS_REST_TOKEN = "token";

  const originalFetch = globalThis.fetch;
  let calls = 0;
  globalThis.fetch = async (url, init) => {
    calls += 1;
    assert.ok(String(url).includes("/pipeline"));
    const body = JSON.parse(init.body);
    assert.equal(body.length, 1);
    assert.equal(body[0][0], "EVAL");
    assert.equal(body[0][2], 1);
    assert.equal(body[0][3], "k");
    assert.equal(body[0][4], 60);
    return {
      ok: true,
      async json() {
        return [{ result: [1, 60] }];
      },
    };
  };

  try {
    const result = await upstashRateLimitFixedWindow({
      key: "k",
      limit: 20,
      windowSeconds: 60,
    });
    assert.deepEqual(result, { allowed: true });
    assert.equal(calls, 1);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("upstashRateLimitFixedWindow returns retryAfter from TTL", async () => {
  process.env.UPSTASH_REDIS_REST_URL = "https://example.upstash.io";
  process.env.UPSTASH_REDIS_REST_TOKEN = "token";

  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () => ({
    ok: true,
    async json() {
      return [{ result: [21, 10] }];
    },
  });

  try {
    const result = await upstashRateLimitFixedWindow({
      key: "k2",
      limit: 20,
      windowSeconds: 60,
    });
    assert.deepEqual(result, { allowed: false, retryAfter: 10 });
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("upstashRateLimitFixedWindow falls back to local fixed-window limiting on Redis failure", async () => {
  process.env.UPSTASH_REDIS_REST_URL = "https://example.upstash.io";
  process.env.UPSTASH_REDIS_REST_TOKEN = "token";

  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () => {
    throw new Error("redis unreachable");
  };

  try {
    const first = await upstashRateLimitFixedWindow({
      key: "fallback-key",
      limit: 2,
      windowSeconds: 60,
    });
    const second = await upstashRateLimitFixedWindow({
      key: "fallback-key",
      limit: 2,
      windowSeconds: 60,
    });
    const third = await upstashRateLimitFixedWindow({
      key: "fallback-key",
      limit: 2,
      windowSeconds: 60,
    });
    assert.deepEqual(first, { allowed: true });
    assert.deepEqual(second, { allowed: true });
    assert.equal(third.allowed, false);
    assert.ok(typeof third.retryAfter === "number" && third.retryAfter >= 1);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("upstashTryAcquireLock returns true only when SET succeeds", async () => {
  process.env.UPSTASH_REDIS_REST_URL = "https://example.upstash.io";
  process.env.UPSTASH_REDIS_REST_TOKEN = "token";

  const originalFetch = globalThis.fetch;
  let returnedOk = false;
  globalThis.fetch = async () => ({
    ok: true,
    async json() {
      returnedOk = !returnedOk;
      return [{ result: returnedOk ? "OK" : null }];
    },
  });

  try {
    assert.equal(
      await upstashTryAcquireLock({ key: "lock", ttlSeconds: 30 }),
      true
    );
    assert.equal(
      await upstashTryAcquireLock({ key: "lock", ttlSeconds: 30 }),
      false
    );
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("upstashTryAcquireLock returns null when Redis gives no answer", async () => {
  process.env.UPSTASH_REDIS_REST_URL = "https://example.upstash.io";
  process.env.UPSTASH_REDIS_REST_TOKEN = "token";

  const originalFetch = globalThis.fetch;
  try {
    // Over the request quota: HTTP 400 for the whole pipeline.
    globalThis.fetch = async () => ({ ok: false, async json() { return {}; } });
    assert.equal(await upstashTryAcquireLock({ key: "lock", ttlSeconds: 30 }), null);

    // A per-command error inside a 200 pipeline reply.
    globalThis.fetch = async () => ({
      ok: true,
      async json() {
        return [{ error: "ERR max requests limit exceeded" }];
      },
    });
    assert.equal(await upstashTryAcquireLock({ key: "lock", ttlSeconds: 30 }), null);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("upstashReleaseLock deletes lock only when owner token matches", async () => {
  process.env.UPSTASH_REDIS_REST_URL = "https://example.upstash.io";
  process.env.UPSTASH_REDIS_REST_TOKEN = "token";

  const originalFetch = globalThis.fetch;
  const commandsSent = [];
  globalThis.fetch = async (_url, init) => {
    const body = JSON.parse(init.body);
    commandsSent.push(body);
    return {
      ok: true,
      async json() {
        return [{ result: commandsSent.length === 1 ? 1 : 0 }];
      },
    };
  };

  try {
    assert.equal(
      await upstashReleaseLock({ key: "lock", value: "owner-1" }),
      true
    );
    assert.equal(
      await upstashReleaseLock({ key: "lock", value: "stale-owner" }),
      false
    );
    assert.equal(commandsSent[0][0][0], "EVAL");
    assert.equal(commandsSent[0][0][3], "lock");
    assert.equal(commandsSent[0][0][4], "owner-1");
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("upstashReleaseLock returns false without throwing when fetch fails", async () => {
  process.env.UPSTASH_REDIS_REST_URL = "https://example.upstash.io";
  process.env.UPSTASH_REDIS_REST_TOKEN = "token";

  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () => {
    throw new Error("network down");
  };

  try {
    assert.equal(
      await upstashReleaseLock({ key: "lock", value: "owner-1" }),
      false
    );
  } finally {
    globalThis.fetch = originalFetch;
  }
});
