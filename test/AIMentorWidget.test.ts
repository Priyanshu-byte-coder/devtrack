// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { render, screen, waitFor, fireEvent } from "@testing-library/react";
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { AIMentorWidget } from "@/components/AIMentorWidget";
import React from "react";

const mockAIData = {
  data: {
    insights: [
      {
        id: "insight-1",
        type: "consistency",
        title: "High Consistency",
        description: "You coded 5 days in a row!",
        severity: "positive",
      },
    ],
    trend: { direction: "up", percentage: 25 },
    aiSummary:
      "<h3>Weekly Focus</h3><p>Keep up the <strong>great work</strong> in <code>devtrack</code>!</p>",
    generatedAt: "2026-06-01T07:00:00.000Z",
  },
};

describe("AIMentorWidget Component", () => {
  beforeEach(() => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockImplementation(() =>
        Promise.resolve({
          ok: true,
          status: 200,
          json: () => Promise.resolve(mockAIData),
        } as Response)
      )
    );
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.clearAllMocks();
  });

  it("renders loader initially and then renders insights and trend data", async () => {
    render(React.createElement(AIMentorWidget));

    // Loader status should exist initially
    expect(screen.getByRole("status")).toBeInTheDocument();

    await waitFor(() => {
      // Heading AI Mentor
      expect(screen.getByText("AI Mentor")).toBeInTheDocument();
      // Trend text
      expect(screen.getByText(/↑/i)).toBeInTheDocument();
      expect(screen.getByText(/25%/i)).toBeInTheDocument();
      // Insight card
      expect(screen.getByText("High Consistency")).toBeInTheDocument();
      expect(
        screen.getByText("You coded 5 days in a row!")
      ).toBeInTheDocument();
    });
  });

  it("shows 'new' instead of 0% when activity starts from zero", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue({
        ok: true,
        status: 200,
        json: () =>
          Promise.resolve({
            data: {
              ...mockAIData.data,
              trend: { direction: "up", percentage: 0, fromZero: true },
            },
          }),
      } as Response)
    );
    render(React.createElement(AIMentorWidget));

    await waitFor(() => {
      expect(screen.getByText(/no commits in prior period/i)).toBeInTheDocument();
    });
    expect(screen.queryByText(/0%/)).not.toBeInTheDocument();
  });

  it("renders safe HTML formatting post-sanitization", async () => {
    render(React.createElement(AIMentorWidget));

    await waitFor(() => {
      // 1. Check for header element <h3>
      const heading = screen.getByRole("heading", { level: 3 });
      expect(heading).toBeInTheDocument();
      expect(heading.textContent).toBe("Weekly Focus");

      // 2. Check for strong element
      const strongElement = screen.getByText("great work");
      expect(strongElement.tagName).toBe("STRONG");

      // 3. Check for code element
      const codeElement = screen.getByText("devtrack");
      expect(codeElement.tagName).toBe("CODE");
    });
  });

  it("sanitizes and strips malicious script tags and event handlers from HTML", async () => {
    const maliciousData = {
      data: {
        ...mockAIData.data,
        aiSummary: `<h3>Safe Advice</h3><script>alert('malicious script')</script><img src="x" onerror="alert('onerror attack')" /><strong onclick="alert('click attack')">Safe text inside strong</strong>`,
      },
    };

    vi.mocked(global.fetch).mockImplementationOnce(() =>
      Promise.resolve({
        ok: true,
        status: 200,
        json: () => Promise.resolve(maliciousData),
      } as Response)
    );

    render(React.createElement(AIMentorWidget));

    await waitFor(() => {
      // The safe elements should still be rendered correctly
      expect(screen.getByRole("heading", { level: 3 }).textContent).toBe(
        "Safe Advice"
      );
      expect(screen.getByText("Safe text inside strong")).toBeInTheDocument();

      // The script tag should be stripped from the DOM
      const aiSummaryContainer = screen.getByText("Safe Advice").parentElement;
      expect(aiSummaryContainer?.innerHTML).not.toContain("<script>");

      // The onerror and onclick attribute should be stripped
      const img = aiSummaryContainer?.querySelector("img");
      expect(img).toBeInTheDocument();
      expect(img?.getAttribute("onerror")).toBeNull();

      const strong = aiSummaryContainer?.querySelector("strong");
      expect(strong).toBeInTheDocument();
      expect(strong?.getAttribute("onclick")).toBeNull();
    });
  });

  it("toggles collapse and expand states correctly when clicking toggle button", async () => {
    render(React.createElement(AIMentorWidget));

    await waitFor(() => {
      expect(screen.getByText("High Consistency")).toBeInTheDocument();
    });

    const toggleBtn = screen.getByLabelText("Collapse AI Mentor");
    expect(toggleBtn).toBeInTheDocument();

    // Click collapse
    fireEvent.click(toggleBtn);

    // After collapse, the summary and insights should be hidden from view
    await waitFor(() => {
      expect(screen.queryByText("High Consistency")).not.toBeInTheDocument();
      expect(screen.queryByText("Weekly Focus")).not.toBeInTheDocument();
    });

    // Button label should switch to Expand
    const expandBtn = screen.getByLabelText("Expand AI Mentor");
    expect(expandBtn).toBeInTheDocument();

    // Click expand
    fireEvent.click(expandBtn);

    // Insights should reappear
    await waitFor(() => {
      expect(screen.getByText("High Consistency")).toBeInTheDocument();
      expect(screen.getByText("Weekly Focus")).toBeInTheDocument();
    });
  });

  it("renders fallback error message when API call fails", async () => {
    vi.mocked(global.fetch).mockImplementationOnce(() =>
      Promise.reject(new Error("Network Error"))
    );

    render(React.createElement(AIMentorWidget));

    await waitFor(() => {
      expect(
        screen.getByText(
          "AI insights are unavailable right now. Please try again later."
        )
      ).toBeInTheDocument();
    });
  });
  it("retries fetching insights after an API failure", async () => {
    vi.mocked(global.fetch).mockRejectedValueOnce(new Error("Network Error"));

    render(React.createElement(AIMentorWidget));

    const retryButton = await screen.findByRole("button", {
      name: "Retry",
    });

    expect(global.fetch).toHaveBeenCalledTimes(1);

    fireEvent.click(retryButton);

    expect(await screen.findByText("High Consistency")).toBeInTheDocument();

    expect(global.fetch).toHaveBeenCalledTimes(2);

    expect(
      screen.queryByRole("button", { name: "Retry" })
    ).not.toBeInTheDocument();
  });
  it("allows another retry when the first retry fails", async () => {
    vi.mocked(global.fetch)
      .mockRejectedValueOnce(new Error("Initial failure"))
      .mockRejectedValueOnce(new Error("Retry failure"));

    render(React.createElement(AIMentorWidget));

    const retryButton = await screen.findByRole("button", {
      name: "Retry",
    });

    fireEvent.click(retryButton);

    const secondRetryButton = await screen.findByRole("button", {
      name: "Retry",
    });

    expect(global.fetch).toHaveBeenCalledTimes(2);
    expect(secondRetryButton).toBeEnabled();

    fireEvent.click(secondRetryButton);

    expect(await screen.findByText("High Consistency")).toBeInTheDocument();

    expect(global.fetch).toHaveBeenCalledTimes(3);
  });
  it("shows loading and prevents additional retries while fetching", async () => {
    let resolveRetry!: (response: Response) => void;

    vi.mocked(global.fetch)
      .mockRejectedValueOnce(new Error("Network Error"))
      .mockImplementationOnce(
        () =>
          new Promise<Response>((resolve) => {
            resolveRetry = resolve;
          })
      );

    render(React.createElement(AIMentorWidget));

    const retryButton = await screen.findByRole("button", {
      name: "Retry",
    });

    fireEvent.click(retryButton);

    expect(screen.getByRole("status")).toBeInTheDocument();

    expect(
      screen.queryByRole("button", { name: "Retry" })
    ).not.toBeInTheDocument();

    expect(global.fetch).toHaveBeenCalledTimes(2);

    resolveRetry({
      ok: true,
      status: 200,
      json: () => Promise.resolve(mockAIData),
    } as Response);

    expect(await screen.findByText("High Consistency")).toBeInTheDocument();

    expect(global.fetch).toHaveBeenCalledTimes(2);
  });
  it("disables retry when the API rate limit is exceeded", async () => {
    vi.mocked(global.fetch).mockResolvedValueOnce({
      ok: false,
      status: 429,
      headers: new Headers({
        "Retry-After": "60",
      }),
    } as Response);

    render(React.createElement(AIMentorWidget));

    const retryButton = await screen.findByRole("button", {
      name: /^Retry in \d+s$/,
    });

    expect(retryButton).toBeDisabled();

    fireEvent.click(retryButton);

    expect(global.fetch).toHaveBeenCalledTimes(1);
  });
  it("enables retry after the rate-limit waiting period ends", async () => {
    vi.mocked(global.fetch).mockResolvedValueOnce({
      ok: false,
      status: 429,
      headers: new Headers({
        "Retry-After": "1",
      }),
    } as Response);

    render(React.createElement(AIMentorWidget));

    const disabledButton = await screen.findByRole("button", {
      name: "Retry in 1s",
    });

    expect(disabledButton).toBeDisabled();

    const retryButton = await screen.findByRole(
      "button",
      { name: /^Retry$/ },
      { timeout: 3000 }
    );

    expect(retryButton).toBeEnabled();
    expect(global.fetch).toHaveBeenCalledTimes(1);

    fireEvent.click(retryButton);

    expect(await screen.findByText("High Consistency")).toBeInTheDocument();

    expect(global.fetch).toHaveBeenCalledTimes(2);
  });
  it("supports HTTP-date Retry-After headers", async () => {
    const retryDate = new Date(Date.now() + 120000).toUTCString();

    vi.mocked(global.fetch).mockResolvedValueOnce({
      ok: false,
      status: 429,
      headers: new Headers({
        "Retry-After": retryDate,
      }),
    } as Response);

    render(React.createElement(AIMentorWidget));

    const retryButton = await screen.findByRole("button", {
      name: /^Retry in (119|120)s$/,
    });

    expect(retryButton).toBeDisabled();
    expect(global.fetch).toHaveBeenCalledTimes(1);
  });

  it("uses a fallback waiting period when Retry-After is missing", async () => {
    vi.mocked(global.fetch).mockResolvedValueOnce({
      ok: false,
      status: 429,
      headers: new Headers(),
    } as Response);

    render(React.createElement(AIMentorWidget));

    const retryButton = await screen.findByRole("button", {
      name: "Retry in 60s",
    });

    expect(retryButton).toBeDisabled();
    expect(global.fetch).toHaveBeenCalledTimes(1);
  });
});
