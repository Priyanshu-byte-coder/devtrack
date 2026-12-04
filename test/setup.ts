import { beforeEach, vi } from "vitest";

const localStorageMock = (() => {
  let store: Record<string, string> = {};

  return {
    getItem: (key: string) => store[key] ?? null,
    setItem: (key: string, value: string) => {
      store[key] = String(value);
    },
    removeItem: (key: string) => {
      delete store[key];
    },
    clear: () => {
      store = {};
    },
  };
})();

Object.defineProperty(globalThis, "localStorage", {
  configurable: true,
  writable: true,
  value: localStorageMock,
});

process.env.TZ = "UTC";
process.env.NEXT_PUBLIC_SUPABASE_URL = "https://test.supabase.co";
process.env.SUPABASE_SERVICE_ROLE_KEY = "test-key";
process.env.NEXTAUTH_SECRET = "test-secret";
process.env.GITHUB_ID = "test-github-id";
process.env.GITHUB_SECRET = "test-github-secret";

// Use jsdom's localStorage instead of Node's experimental global.
if (typeof window !== "undefined") {
  Object.defineProperty(globalThis, "localStorage", {
    configurable: true,
    value: window.localStorage,
  });
}
vi.mock("server-only", () => ({}));

// Route unit tests stub the transport boundary. Dedicated transport tests unmock it.
vi.mock("@/lib/github-request", async () => {
  const { commitTimelineShim } = await import("./commit-timeline-shim");
  return { githubRequest: commitTimelineShim };
});

// The commit timeline is memoized per process; each test starts from its own mocks.
beforeEach(async () => {
  const search = await import("@/lib/github-search").catch(() => null);
  if (search && typeof search.resetCommitTimelines === "function")
    search.resetCommitTimelines();
});

vi.mock("@/lib/safe-webhook-fetch", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/safe-webhook-fetch")>()),
  safeWebhookFetch: (input: string, init?: RequestInit) => fetch(input, init),
}));

// Ensure localStorage is available in the jsdom test environment.
if (typeof window !== "undefined") {
  Object.defineProperty(globalThis, "localStorage", {
    value: window.localStorage,
    writable: true,
    configurable: true,
  });
}
