import React from "react";
import "@testing-library/jest-dom/vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextIntlClientProvider } from "next-intl";
import { toast } from "sonner";
import CopyLinkButton from "../../src/components/CopyLinkButton";
import enMessages from "../../messages/en.json";

vi.mock("sonner", () => ({
  toast: {
    success: vi.fn(),
    error: vi.fn(),
  },
}));

const mockCopy = vi.fn();
let mockIsCopiedState = false;

vi.mock("@/hooks/useCopyToClipboard", () => ({
  useCopyToClipboard: () => ({
    copy: mockCopy,
    isCopied: () => mockIsCopiedState,
  }),
}));

function renderWithIntl(ui: React.ReactElement) {
  return render(
    <NextIntlClientProvider locale="en" messages={enMessages}>
      {ui}
    </NextIntlClientProvider>
  );
}

describe("CopyLinkButton", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockIsCopiedState = false;
    mockCopy.mockResolvedValue(true);
  });

  it("renders with translated copy profile link label and title", () => {
    renderWithIntl(<CopyLinkButton url="https://devtrack.example/u/octocat" />);

    const button = screen.getByRole("button", { name: "Copy profile link" });
    expect(button).toBeInTheDocument();
    expect(button).toHaveAttribute("title", "Copy profile link");
    expect(screen.getByText("Copy link")).toBeInTheDocument();
  });

  it("calls copy and displays success toast when copy succeeds", async () => {
    mockCopy.mockResolvedValue(true);
    renderWithIntl(<CopyLinkButton url="https://devtrack.example/u/octocat" />);

    const button = screen.getByRole("button", { name: "Copy profile link" });
    fireEvent.click(button);

    await waitFor(() => {
      expect(mockCopy).toHaveBeenCalledWith(
        "https://devtrack.example/u/octocat"
      );
      expect(toast.success).toHaveBeenCalledWith("Link copied!", {
        duration: 2000,
      });
    });
  });

  it("displays error toast when copy fails", async () => {
    mockCopy.mockResolvedValue(false);
    renderWithIntl(<CopyLinkButton url="https://devtrack.example/u/octocat" />);

    const button = screen.getByRole("button", { name: "Copy profile link" });
    fireEvent.click(button);

    await waitFor(() => {
      expect(mockCopy).toHaveBeenCalledWith(
        "https://devtrack.example/u/octocat"
      );
      expect(toast.error).toHaveBeenCalledWith("Failed to copy link.");
    });
  });
});
