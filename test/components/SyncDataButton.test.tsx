import React from "react";
import "@testing-library/jest-dom/vitest";
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { toast } from "sonner";
import SyncDataButton from "@/components/SyncDataButton";
import { registerDashboardRefresh } from "@/lib/dashboard-sync";

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }) }));
vi.mock("next-intl", () => ({ useTranslations: () => (key: string) => key }));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

it.each([false, true])(
  "waits for every widget before reporting failure=%s",
  async (fails) => {
    let finish!: () => void;
    const slow = vi.fn(
      () =>
        new Promise<void>((resolve) => {
          finish = resolve;
        })
    );
    const removeSlow = registerDashboardRefresh(slow);
    const removeFast = registerDashboardRefresh(async () => {
      if (fails) throw new Error("offline");
    });
    try {
      render(<SyncDataButton />);
      const button = screen.getByRole("button");
      await act(async () => {
        fireEvent.click(button);
        fireEvent.click(button);
      });
      expect(slow).toHaveBeenCalledTimes(1);
      expect(button).toBeDisabled();
      expect(toast.success).not.toHaveBeenCalled();
      expect(toast.error).not.toHaveBeenCalled();
      await act(async () => {
        finish();
      });
      expect(button).toBeEnabled();
      expect(toast.success).toHaveBeenCalledTimes(fails ? 0 : 1);
      expect(toast.error).toHaveBeenCalledTimes(fails ? 1 : 0);
    } finally {
      removeSlow();
      removeFast();
    }
  }
);
