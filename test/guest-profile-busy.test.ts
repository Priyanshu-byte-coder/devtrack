// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({ unstable_cache: (fn: unknown) => fn }));
vi.mock("@/lib/github-app", () => ({
  resolveServerGitHubToken: vi.fn(async () => "token"),
}));
vi.mock("@/lib/github-request", () => ({ githubRequest: vi.fn() }));
vi.mock("@/lib/supabase-admin", () => ({
  isSupabaseAdminAvailable: () => false,
  supabaseAdmin: null,
}));

import { githubRequest } from "@/lib/github-request";
import {
  fetchGuestProfile,
  GuestProfileUnavailableError,
} from "@/lib/guest-profile";

const reply = (status: number, body: unknown) =>
  vi.mocked(githubRequest).mockResolvedValue(
    new Response(JSON.stringify(body), {
      status,
      headers: { "x-ratelimit-remaining": "4000" },
    })
  );

beforeEach(() => vi.mocked(githubRequest).mockReset());

describe("fetchGuestProfile when GitHub struggles", () => {
  it("doesn't pause guest pages when a reply has no rate-limit header", async () => {
    vi.mocked(githubRequest).mockResolvedValueOnce(
      new Response("{}", { status: 502 })
    );
    await fetchGuestProfile("octocat").catch(() => undefined);
    // The next call reaches GitHub instead of being held back by the guard.
    reply(401, {});
    await fetchGuestProfile("octocat").catch(() => undefined);
    expect(githubRequest).toHaveBeenCalledTimes(2);
  });

  it("treats a GitHub 5xx as busy, not a crash", async () => {
    reply(502, {});
    await expect(fetchGuestProfile("octocat")).rejects.toBeInstanceOf(
      GuestProfileUnavailableError
    );
  });

  it("treats a 200 with a cut-off body as busy, not a crash", async () => {
    vi.mocked(githubRequest).mockResolvedValue(
      new Response('{"data":{"user":{"login":"oct', {
        status: 200,
        headers: { "x-ratelimit-remaining": "4000" },
      })
    );
    await expect(fetchGuestProfile("octocat")).rejects.toBeInstanceOf(
      GuestProfileUnavailableError
    );
  });

  it("treats exceeded resource limits as busy", async () => {
    reply(200, {
      errors: [
        {
          type: "RESOURCE_LIMITS_EXCEEDED",
          message: "Resource limits for this query exceeded.",
        },
      ],
    });
    await expect(fetchGuestProfile("octocat")).rejects.toBeInstanceOf(
      GuestProfileUnavailableError
    );
  });

  it("still surfaces other GraphQL errors", async () => {
    reply(200, { errors: [{ type: "SOMETHING_ELSE", message: "bad query" }] });
    const err = await fetchGuestProfile("octocat").catch((e: unknown) => e);
    expect(err).toBeInstanceOf(Error);
    expect(err).not.toBeInstanceOf(GuestProfileUnavailableError);
  });

  it("still surfaces a 4xx", async () => {
    reply(401, {});
    const err = await fetchGuestProfile("octocat").catch((e: unknown) => e);
    expect(err).not.toBeInstanceOf(GuestProfileUnavailableError);
  });
});
