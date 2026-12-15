import "@testing-library/jest-dom/vitest";
import { fireEvent, render, screen, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import AppShell from "@/components/shell/AppShell";

const { push } = vi.hoisted(() => ({ push: vi.fn() }));
vi.mock("next/navigation", () => ({
  usePathname: () => "/dashboard",
  useRouter: () => ({ push }),
}));
vi.mock("next-auth/react", () => ({ useSession: () => ({ data: null }) }));
vi.mock("next-intl", () => ({ useTranslations: () => (key: string) => key }));
vi.mock("@/hooks/useUserSettings", () => ({
  useUserSettings: () => ({ data: undefined }),
}));
vi.mock("@/components/AccountToggle", () => ({ default: () => null }));
vi.mock("@/components/NotificationBell", () => ({ default: () => null }));
vi.mock("@/components/SyncDataButton", () => ({ default: () => null }));
vi.mock("@/components/ThemeToggle", () => ({ default: () => null }));

function renderLookup() {
  render(<AppShell>Dashboard</AppShell>);
  return screen.getByRole("search", { name: "lookup.aria" });
}

function submit(form: HTMLElement, value: string) {
  fireEvent.change(within(form).getByRole("textbox"), { target: { value } });
  fireEvent.submit(form);
}

describe("dashboard developer lookup", () => {
  beforeEach(() => {
    push.mockClear();
  });

  it.each([
    "OctoCat",
    "  @OctoCat  ",
    "https://github.com/OctoCat/?tab=repositories",
    "github.com/OctoCat",
  ])("opens the public profile for %s", (value) => {
    const form = renderLookup();
    submit(form, value);
    expect(push).toHaveBeenCalledExactlyOnceWith("/u/octocat");
    expect(within(form).getByRole("textbox")).toHaveValue("");
  });

  it.each(["https://github.com/octocat/repo", "https://example.com/octocat"])(
    "rejects %s without navigating",
    (value) => {
      const form = renderLookup();
      submit(form, value);
      expect(push).not.toHaveBeenCalled();
      expect(within(form).getByRole("textbox")).toHaveAttribute(
        "aria-invalid",
        "true"
      );
      expect(within(form).getByRole("alert")).toBeInTheDocument();
    }
  );
});
