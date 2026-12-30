import React from "react";
import "@testing-library/jest-dom/vitest";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { toast } from "sonner";
import CopyDuelSummaryButton from "@/components/compare/CopyDuelSummaryButton";

vi.mock("sonner", () => ({
  toast: {
    success: vi.fn(),
    error: vi.fn(),
  },
}));

const mockCopy = vi.fn();
vi.mock("@/hooks/useCopyToClipboard", () => ({
  useCopyToClipboard: () => ({
    copy: mockCopy,
    isCopied: () => false,
  }),
}));

const summary = "## @a vs @b on DevTrack\n\n**@a wins 2–1**";

describe("CopyDuelSummaryButton", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockCopy.mockResolvedValue(true);
  });

  afterEach(() => {
    cleanup();
  });

  it("copies the Markdown summary and confirms with a toast", async () => {
    render(<CopyDuelSummaryButton summary={summary} />);

    fireEvent.click(
      screen.getByRole("button", { name: "Copy Markdown summary" })
    );

    await waitFor(() => {
      expect(mockCopy).toHaveBeenCalledExactlyOnceWith(summary);
      expect(toast.success).toHaveBeenCalledWith("Markdown summary copied!", {
        duration: 2000,
      });
    });
    expect(screen.getByText("Copy Markdown")).toBeInTheDocument();
  });

  it("shows an error toast when copying fails", async () => {
    mockCopy.mockResolvedValue(false);
    render(<CopyDuelSummaryButton summary={summary} />);

    fireEvent.click(
      screen.getByRole("button", { name: "Copy Markdown summary" })
    );

    await waitFor(() => {
      expect(toast.error).toHaveBeenCalledWith(
        "Failed to copy Markdown summary."
      );
    });
  });
});
