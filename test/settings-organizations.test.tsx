/** @vitest-environment jsdom */
import "@testing-library/jest-dom/vitest";
import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { afterEach, expect, it, vi } from "vitest";
import messages from "../messages/en.json";
import SettingsPage from "../src/app/dashboard/settings/page";
import { ThemeProvider } from "../src/components/ThemeContext";

vi.mock("next-auth/react", () => {
  const data = { githubLogin: "test-user", githubId: "12345" };
  return { useSession: () => ({ status: "authenticated", data }) };
});
vi.mock("next/navigation", () => {
  const params = new URLSearchParams();
  const router = { push: vi.fn(), replace: vi.fn(), refresh: vi.fn() };
  return { useSearchParams: () => params, useRouter: () => router };
});
vi.mock("sonner", () => ({ toast: { error: vi.fn(), success: vi.fn() } }));

afterEach(() => vi.unstubAllGlobals());

it("keeps saved organization settings visible and serializes updates", async () => {
  const { toast } = await import("sonner");
  vi.stubGlobal(
    "IntersectionObserver",
    class {
      observe() {}
      disconnect() {}
    }
  );
  const requests: Array<Record<string, boolean>> = [];
  let finishSave!: (response: Response) => void;
  const pending = new Promise<Response>((resolve) => {
    finishSave = resolve;
  });
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init?: RequestInit) => {
      if (url === "/api/user/orgs" && init?.method === "POST") {
        requests.push(JSON.parse(String(init.body)).config);
        if (requests.length === 1) return Response.json({}, { status: 500 });
        if (requests.length === 2) return pending;
        return Response.json({ success: true });
      }
      if (url === "/api/user/orgs")
        return Response.json({
          config: {},
          accounts: [
            {
              githubId: "12345",
              githubLogin: "test-user",
              hasOrgScope: true,
              orgs: [
                {
                  id: 1,
                  login: "first-org",
                  avatarUrl: "https://avatars.githubusercontent.com/u/1",
                },
                {
                  id: 2,
                  login: "second-org",
                  avatarUrl: "https://avatars.githubusercontent.com/u/2",
                },
              ],
            },
          ],
        });
      if (url === "/api/user/settings")
        return Response.json({
          id: "1",
          github_login: "test-user",
          bio: "",
          timezone: "UTC",
        });
      return Response.json({ accounts: [], repos: [] });
    })
  );

  render(
    <NextIntlClientProvider locale="en" messages={messages} timeZone="UTC">
      <ThemeProvider>
        <SettingsPage />
      </ThemeProvider>
    </NextIntlClientProvider>
  );

  const first = await screen.findByRole<HTMLInputElement>("checkbox", {
    name: "Toggle first-org",
  });
  const second = screen.getByRole<HTMLInputElement>("checkbox", {
    name: "Toggle second-org",
  });
  expect(first.checked).toBe(true);

  fireEvent.click(first);
  await waitFor(() =>
    expect(toast.error).toHaveBeenCalledWith(
      "Failed to update organization sync settings."
    )
  );
  expect(first.checked).toBe(true);

  fireEvent.click(first);
  expect(first.checked).toBe(true);
  expect(first.disabled).toBe(true);
  expect(second.disabled).toBe(true);
  fireEvent.click(second);
  expect(requests).toEqual([{ "first-org": false }, { "first-org": false }]);

  await act(async () => finishSave(Response.json({ success: true })));
  expect(first.checked).toBe(false);
  expect(second.disabled).toBe(false);
  fireEvent.click(second);
  await waitFor(() => expect(second.checked).toBe(false));
  expect(requests[2]).toEqual({ "first-org": false, "second-org": false });
});

it("prevents organization edits when settings fail to load", async () => {
  vi.stubGlobal(
    "IntersectionObserver",
    class {
      observe() {}
      disconnect() {}
    }
  );
  vi.spyOn(console, "error").mockImplementation(() => {});
  const fetchMock = vi.fn(async (url: string) =>
    url === "/api/user/orgs"
      ? Response.json({ error: "Unavailable" }, { status: 503 })
      : Response.json({ accounts: [], repos: [] })
  );
  vi.stubGlobal("fetch", fetchMock);
  render(
    <NextIntlClientProvider locale="en" messages={messages} timeZone="UTC">
      <ThemeProvider>
        <SettingsPage />
      </ThemeProvider>
    </NextIntlClientProvider>
  );
  expect(await screen.findByRole("alert")).toHaveTextContent(
    "Couldn't load organization settings"
  );
  expect(screen.queryByRole("checkbox", { name: /Toggle .*org/ })).toBeNull();
  vi.restoreAllMocks();
});
