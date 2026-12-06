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

test("upstashRateLimitFixedWindow sets expiry for new buckets", async () => {
  process.env.UPSTASH_REDIS_REST_URL = "https://example.upstash.io";
  process.env.UPSTASH_REDIS_REST_TOKEN = "token";

  const originalFetch = globalThis.fetch;
  let call = 0;
  globalThis.fetch = async (url, init) => {
    call += 1;
    assert.ok(String(url).includes("/pipeline"));
    const body = JSON.parse(init.body);

    if (call === 1) {
      assert.deepEqual(body, [
        ["INCR", "k"],
        ["TTL", "k"],
      ]);
      return {
        ok: true,
        async json() {
          return [{ result: 1 }, { result: -1 }];
        },
      };
    }

    assert.deepEqual(body, [["EXPIRE", "k", 60]]);
    return {
      ok: true,
      async json() {
        return [{ result: 1 }];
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
      return [{ result: 21 }, { result: 10 }];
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
