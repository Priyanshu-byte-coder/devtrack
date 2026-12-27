/**
 * The weekly digest must claim a user before it emails them.
 *
 * The cooldown is checked against the row read at the start of the run, and
 * the send is recorded only after the email is out. Two runs that overlap, such
 * as a cut-off call retried while the first is still working, both read the
 * old timestamp and both sent. A failed write was also ignored, so the next run
 * (the digest is called up to five times a day) sent the same email again.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { GET } from "@/app/api/cron/weekly-digest/route";

type Row = {
  id: string;
  github_login: string;
  email: string;
  weekly_digest_opt_in: boolean;
  last_digest_sent_at: string | null;
};

const mocks = vi.hoisted(() => ({
  from: vi.fn(),
  resendFetch: vi.fn(),
}));

vi.mock("@/lib/supabase", () => ({
  supabaseAdmin: { from: mocks.from },
}));

vi.mock("@/lib/leaderboard", () => ({
  savedLeaderboard: vi.fn().mockResolvedValue(null),
}));

vi.stubGlobal("fetch", mocks.resendFetch);

let table: Row[] = [];
let failUpdates = false;
let remainingFailedUpdates = 0;

/** A small in-memory `users` table that applies each update atomically. */
class Query implements PromiseLike<unknown> {
  private filters: Array<(row: Row) => boolean> = [];
  private op: "select" | "update" = "select";
  private patch: Partial<Row> = {};
  private head = false;
  private returning = false;
  private bounds: [number, number] | null = null;

  select(_columns?: string, options?: { head?: boolean }) {
    if (this.op === "update") this.returning = true;
    else this.head = Boolean(options?.head);
    return this;
  }
  update(patch: Partial<Row>) {
    this.op = "update";
    this.patch = patch;
    return this;
  }
  eq(column: keyof Row, value: unknown) {
    this.filters.push((row) => row[column] === value);
    return this;
  }
  is(column: keyof Row, value: null) {
    this.filters.push((row) => (row[column] ?? null) === value);
    return this;
  }
  gte(column: keyof Row, value: string) {
    this.filters.push((row) => {
      const cell = row[column];
      return typeof cell === "string" && cell >= value;
    });
    return this;
  }
  not(column: keyof Row) {
    this.filters.push((row) => row[column] != null);
    return this;
  }
  order() {
    return this;
  }
  range(from: number, to: number) {
    this.bounds = [from, to];
    return this;
  }

  private run() {
    const matches = table.filter((row) =>
      this.filters.every((filter) => filter(row))
    );
    if (this.op === "update") {
      if (failUpdates || remainingFailedUpdates > 0) {
        if (remainingFailedUpdates > 0) remainingFailedUpdates--;
        return { data: null, error: { message: "db down" } };
      }
      for (const row of matches) Object.assign(row, this.patch);
      return {
        data: this.returning ? matches.map((row) => ({ id: row.id })) : null,
        error: null,
      };
    }
    if (this.head) return { count: matches.length, error: null };
    const page = this.bounds
      ? matches.slice(this.bounds[0], this.bounds[1] + 1)
      : matches;
    return { data: page.map((row) => ({ ...row })), error: null };
  }

  then<T1 = unknown, T2 = never>(
    resolve?: ((value: unknown) => T1 | PromiseLike<T1>) | null,
    reject?: ((reason: unknown) => T2 | PromiseLike<T2>) | null
  ): PromiseLike<T1 | T2> {
    return Promise.resolve(this.run()).then(resolve, reject);
  }
}

function request() {
  return new Request("http://localhost/api/cron/weekly-digest", {
    headers: { authorization: "Bearer s3cr3t" },
  });
}

function user(id: string, lastSent: string | null = null): Row {
  return {
    id,
    github_login: `dev-${id}`,
    email: `${id}@example.com`,
    weekly_digest_opt_in: true,
    last_digest_sent_at: lastSent,
  };
}

function recentSentRows(count: number): Row[] {
  const sentAt = new Date().toISOString();
  return Array.from({ length: count }, (_, i) => ({
    id: `sent-${String(i).padStart(2, "0")}`,
    github_login: `sent-${i}`,
    email: `sent-${i}@example.com`,
    weekly_digest_opt_in: false,
    last_digest_sent_at: sentAt,
  }));
}

function eligibleUsers(count: number): Row[] {
  return Array.from({ length: count }, (_, i) =>
    user(`u-${String(i).padStart(2, "0")}`)
  );
}

describe("weekly digest claims a user before sending", () => {
  afterEach(() => vi.useRealTimers());
  beforeEach(() => {
    vi.clearAllMocks();
    vi.unstubAllEnvs();
    vi.stubEnv("CRON_SECRET", "s3cr3t");
    vi.stubEnv("RESEND_API_KEY", "resend-key");
    vi.stubEnv("GITHUB_TOKEN", "");
    failUpdates = false;
    remainingFailedUpdates = 0;
    table = [];
    mocks.from.mockImplementation(() => new Query());
    // Resend takes a moment, so overlapping runs both reach the send.
    mocks.resendFetch.mockImplementation(async () => {
      await new Promise((resolve) => setTimeout(resolve, 5));
      return { ok: true, status: 200 };
    });
  });

  it("emails a user once when two runs overlap", async () => {
    table = [user("a")];

    const [first, second] = await Promise.all([
      GET(request()).then((res) => res.json()),
      GET(request()).then((res) => res.json()),
    ]);

    expect(mocks.resendFetch).toHaveBeenCalledTimes(1);
    expect(first.emailsSent + second.emailsSent).toBe(1);
  });

  it("does not email when the claim cannot be written", async () => {
    table = [user("a")];
    failUpdates = true;

    const json = await (await GET(request())).json();

    expect(mocks.resendFetch).not.toHaveBeenCalled();
    expect(json.emailsSent).toBe(0);
    expect(json.emailsFailed).toBe(1);
  });

  it("gives the claim back when Resend rejects the email, so the next run retries", async () => {
    table = [user("a", "2026-12-01T09:00:00.000+00:00")];
    mocks.resendFetch.mockResolvedValueOnce({
      ok: false,
      status: 500,
      text: async () => "boom",
    });

    const json = await (await GET(request())).json();

    expect(json.emailsFailed).toBe(1);
    expect(table[0].last_digest_sent_at).toBe("2026-12-01T09:00:00.000+00:00");

    const again = await (await GET(request())).json();
    expect(again.emailsSent).toBe(1);
  });

  it("aborts a stalled send and retains the claim when delivery is uncertain", async () => {
    vi.useFakeTimers();
    table = [user("a")];
    mocks.resendFetch.mockImplementation(
      (_url: string, options: RequestInit) =>
        new Promise((_resolve, reject) => {
          options.signal!.addEventListener(
            "abort",
            () => reject(new Error("aborted")),
            { once: true }
          );
        })
    );

    const run = GET(request());
    await vi.advanceTimersByTimeAsync(8000);
    const json = await (await run).json();
    expect(json.emailsFailed).toBe(1);
    expect(table[0].last_digest_sent_at).not.toBeNull();
    const again = await (await GET(request())).json();
    expect(again.skippedCount).toBe(1);
    expect(mocks.resendFetch).toHaveBeenCalledTimes(1);
  });

  it("passes an abort signal and retains the claim on a network error", async () => {
    table = [user("a")];
    mocks.resendFetch.mockRejectedValueOnce(new Error("connection lost"));
    const json = await (await GET(request())).json();
    expect(json.emailsFailed).toBe(1);
    expect(mocks.resendFetch.mock.calls[0][1].signal).toBeInstanceOf(
      AbortSignal
    );
    expect(table[0].last_digest_sent_at).not.toBeNull();
  });

  it("gives the claim back when no mailer is configured", async () => {
    vi.stubEnv("RESEND_API_KEY", "");
    table = [user("a")];

    const json = await (await GET(request())).json();

    expect(json.skippedUnconfigured).toBe(1);
    expect(table[0].last_digest_sent_at).toBeNull();
  });

  it("leaves a user alone for the cooldown once their email is sent", async () => {
    table = [user("a")];

    const first = await (await GET(request())).json();
    const second = await (await GET(request())).json();

    expect(first.emailsSent).toBe(1);
    expect(second.emailsSent).toBe(0);
    expect(second.skippedCount).toBe(1);
    expect(mocks.resendFetch).toHaveBeenCalledTimes(1);
  });

  describe("daily send limit quota accounting", () => {
    it("does not count released Resend HTTP 500 failures against the daily quota", async () => {
      const pending = eligibleUsers(10);
      table = [...recentSentRows(85), ...pending];
      let calls = 0;
      mocks.resendFetch.mockImplementation(async () => {
        calls++;
        if (calls <= 5) {
          return { ok: false, status: 500, text: async () => "boom" };
        }
        return { ok: true, status: 200 };
      });

      const json = await (await GET(request())).json();

      expect(json.emailsFailed).toBe(5);
      expect(json.emailsSent).toBe(5);
      expect(json.limitReached).toBe(false);
      expect(mocks.resendFetch).toHaveBeenCalledTimes(10);
      for (const row of pending.slice(0, 5)) {
        expect(row.last_digest_sent_at).toBeNull();
      }
      for (const row of pending.slice(5)) {
        expect(row.last_digest_sent_at).not.toBeNull();
      }
    });

    it("does not count database claim failures against the daily quota", async () => {
      table = [...recentSentRows(85), ...eligibleUsers(10)];
      remainingFailedUpdates = 5;

      const json = await (await GET(request())).json();

      expect(json.emailsFailed).toBe(5);
      expect(json.emailsSent).toBe(5);
      expect(json.limitReached).toBe(false);
      expect(mocks.resendFetch).toHaveBeenCalledTimes(5);
    });

    it("still counts uncertain deliveries towards the daily limit", async () => {
      table = [...recentSentRows(85), ...eligibleUsers(10)];
      mocks.resendFetch.mockRejectedValue(new Error("connection lost"));

      const json = await (await GET(request())).json();

      expect(json.emailsFailed).toBe(5);
      expect(json.emailsSent).toBe(0);
      expect(json.limitReached).toBe(true);
      expect(mocks.resendFetch).toHaveBeenCalledTimes(5);
    });

    it("still enforces the daily limit for actual successful sends", async () => {
      table = [...recentSentRows(85), ...eligibleUsers(10)];

      const json = await (await GET(request())).json();

      expect(json.emailsSent).toBe(5);
      expect(json.emailsFailed).toBe(0);
      expect(json.limitReached).toBe(true);
      expect(mocks.resendFetch).toHaveBeenCalledTimes(5);
    });

    it("processes remaining eligible users after definitive failures before stopping at the limit", async () => {
      table = [...recentSentRows(88), ...eligibleUsers(15)];
      let calls = 0;
      mocks.resendFetch.mockImplementation(async () => {
        calls++;
        if (calls <= 5) {
          return { ok: false, status: 500, text: async () => "boom" };
        }
        return { ok: true, status: 200 };
      });

      const json = await (await GET(request())).json();

      expect(json.emailsFailed).toBe(5);
      expect(json.emailsSent).toBe(5);
      expect(json.limitReached).toBe(true);
      expect(mocks.resendFetch).toHaveBeenCalledTimes(10);
    });
  });
});
