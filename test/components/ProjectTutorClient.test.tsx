import React from "react";
import "@testing-library/jest-dom/vitest";
import {
  act,
  render,
  screen,
  fireEvent,
  waitFor,
  cleanup,
  within,
} from "@testing-library/react";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { NextIntlClientProvider } from "next-intl";
import enMessages from "../../messages/en.json";
import ProjectTutorClient from "../../src/components/ProjectTutorClient";

function renderWithIntl(ui: React.ReactElement = <ProjectTutorClient />) {
  return render(
    <NextIntlClientProvider locale="en" messages={enMessages}>
      {ui}
    </NextIntlClientProvider>
  );
}

function mockResponse(body: unknown, status = 200) {
  return Promise.resolve(
    new Response(JSON.stringify(body), {
      status,
      headers: { "content-type": "application/json" },
    })
  );
}

const SAMPLE_ANALYSIS =
  "React is a declarative, efficient, and flexible JavaScript library for building user interfaces.";

const SAMPLE_QUESTIONS = {
  easy: [
    "What is the difference between state and props in React?",
    "What is JSX and how does Babel transform it?",
  ],
  medium: [
    "How does React's virtual DOM diffing algorithm work?",
    "When should you use useMemo versus useCallback?",
  ],
  advanced: [
    "Explain how React Fiber achieves incremental rendering and concurrency.",
    "How does the lane priority model work in React 18?",
  ],
};

describe("ProjectTutorClient", () => {
  let fetchMock: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it("renders the initial form with disabled analyze button and helpful placeholder note", () => {
    renderWithIntl(<ProjectTutorClient />);

    expect(
      screen.getByRole("heading", { level: 1, name: "Project tutor" })
    ).toBeInTheDocument();
    expect(
      screen.getByText(
        "Paste a GitHub repository to get an overview, likely interview questions and a tutor you can quiz."
      )
    ).toBeInTheDocument();

    const input = screen.getByLabelText("GitHub repository URL");
    expect(input).toBeInTheDocument();
    expect(input).toHaveAttribute(
      "placeholder",
      "https://github.com/owner/repo"
    );
    expect(input).toHaveValue("");

    const analyzeButton = screen.getByRole("button", { name: "Analyze" });
    expect(analyzeButton).toBeInTheDocument();
    expect(analyzeButton).toBeDisabled();

    expect(
      screen.getByText(
        "Works best with your own projects: the tutor reads the README, languages and structure."
      )
    ).toBeInTheDocument();

    expect(screen.queryByRole("tablist")).not.toBeInTheDocument();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("enables the analyze button when a non-empty repository URL is entered", () => {
    renderWithIntl(<ProjectTutorClient />);

    const input = screen.getByLabelText("GitHub repository URL");
    const analyzeButton = screen.getByRole("button", { name: "Analyze" });

    fireEvent.change(input, {
      target: { value: "https://github.com/facebook/react" },
    });
    expect(analyzeButton).not.toBeDisabled();

    fireEvent.change(input, { target: { value: "   " } });
    expect(analyzeButton).toBeDisabled();
  });

  it("displays loading state while analysis is pending", async () => {
    const overview = Promise.withResolvers<Response>();
    fetchMock.mockReturnValue(overview.promise);

    renderWithIntl(<ProjectTutorClient />);

    const input = screen.getByLabelText("GitHub repository URL");
    fireEvent.change(input, {
      target: { value: "https://github.com/facebook/react" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Analyze" }));

    expect(screen.getByRole("button", { name: "Analyzing…" })).toBeDisabled();
    expect(screen.getByText("Analyzing repository")).toBeInTheDocument();
    expect(
      screen.queryByText(
        "Works best with your own projects: the tutor reads the README, languages and structure."
      )
    ).not.toBeInTheDocument();

    overview.resolve(await mockResponse({ analysis: SAMPLE_ANALYSIS }));
    expect(await screen.findByText(SAMPLE_ANALYSIS)).toBeInTheDocument();
    expect(fetchMock).toHaveBeenCalledTimes(1);

    await waitFor(() => {
      expect(
        screen.getByRole("button", { name: "Analyze" })
      ).toBeInTheDocument();
    });
  });

  it("displays an alert error message when the API request fails with a network error", async () => {
    fetchMock.mockRejectedValue(new Error("Network connection lost"));

    renderWithIntl(<ProjectTutorClient />);

    const input = screen.getByLabelText("GitHub repository URL");
    fireEvent.change(input, {
      target: { value: "https://github.com/facebook/react" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Analyze" }));

    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("Network connection lost");
    expect(screen.getByRole("button", { name: "Analyze" })).not.toBeDisabled();
    expect(screen.queryByRole("tablist")).not.toBeInTheDocument();
  });

  it("displays an alert error message when the API returns an error status and payload", async () => {
    fetchMock.mockImplementation(() =>
      mockResponse(
        { error: "Repository is private or cannot be accessed." },
        403
      )
    );

    renderWithIntl(<ProjectTutorClient />);

    const input = screen.getByLabelText("GitHub repository URL");
    fireEvent.change(input, {
      target: { value: "https://github.com/private/repo" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Analyze" }));

    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent(
      "Repository is private or cannot be accessed."
    );
  });

  it("explains a repository that isn't public in the user's language", async () => {
    fetchMock.mockImplementation(() =>
      mockResponse({ error: "Repository not found or not public" }, 404)
    );

    renderWithIntl(<ProjectTutorClient />);

    fireEvent.change(screen.getByLabelText("GitHub repository URL"), {
      target: { value: "https://github.com/acme/secret" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Analyze" }));

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "The tutor works with public repositories only, and there isn't one your GitHub account can see at that address."
    );
  });

  it("displays fallback error message when error response lacks specific text", async () => {
    fetchMock.mockImplementation(() =>
      Promise.resolve(new Response("Internal Server Error", { status: 500 }))
    );

    renderWithIntl(<ProjectTutorClient />);

    const input = screen.getByLabelText("GitHub repository URL");
    fireEvent.change(input, {
      target: { value: "https://github.com/owner/failing" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Analyze" }));

    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("The tutor is unavailable right now.");
  });

  it("displays analysis overview after successful repository analysis", async () => {
    fetchMock.mockImplementation((_url: string, init?: RequestInit) => {
      const body = JSON.parse((init?.body as string) || "{}");
      if (body.action === "analyze") {
        return mockResponse({ analysis: SAMPLE_ANALYSIS });
      }
      if (body.action === "questions") {
        return mockResponse({ questions: SAMPLE_QUESTIONS });
      }
      return mockResponse({});
    });

    renderWithIntl(<ProjectTutorClient />);

    const input = screen.getByLabelText("GitHub repository URL");
    fireEvent.change(input, {
      target: { value: "https://github.com/facebook/react" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Analyze" }));

    await waitFor(() => {
      expect(
        screen.getByRole("tablist", { name: "Project tutor sections" })
      ).toBeInTheDocument();
    });

    const overviewTab = screen.getByRole("tab", { name: "Overview" });
    expect(overviewTab).toHaveAttribute("aria-selected", "true");
    expect(screen.getByText(SAMPLE_ANALYSIS)).toBeInTheDocument();
  });

  it("renders the Markdown overview as formatted text, not raw markers", async () => {
    fetchMock.mockImplementation((_url: string, init?: RequestInit) => {
      const body = JSON.parse((init?.body as string) || "{}");
      if (body.action === "analyze") {
        return mockResponse({
          analysis:
            "## Project Summary\n\nBuilt with **Next.js**.\n\n- Auth\n- Caching",
        });
      }
      return mockResponse({ questions: SAMPLE_QUESTIONS });
    });

    renderWithIntl(<ProjectTutorClient />);

    fireEvent.change(screen.getByLabelText("GitHub repository URL"), {
      target: { value: "https://github.com/facebook/react" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Analyze" }));

    expect(
      await screen.findByRole("heading", { level: 3, name: "Project Summary" })
    ).toBeInTheDocument();
    expect(screen.getByText("Next.js").tagName).toBe("STRONG");
    expect(screen.getByText("Auth").tagName).toBe("LI");
    expect(screen.queryByText(/##|\*\*/)).not.toBeInTheDocument();
  });

  it("formats Markdown in tutor replies but keeps the user's message literal", async () => {
    fetchMock.mockImplementation((_url: string, init?: RequestInit) => {
      const body = JSON.parse((init?.body as string) || "{}");
      if (body.action === "analyze") {
        return mockResponse({ analysis: SAMPLE_ANALYSIS });
      }
      if (body.action === "questions") {
        return mockResponse({ questions: SAMPLE_QUESTIONS });
      }
      return mockResponse({ answer: "Use **memoization** here." });
    });

    renderWithIntl(<ProjectTutorClient />);

    fireEvent.change(screen.getByLabelText("GitHub repository URL"), {
      target: { value: "https://github.com/facebook/react" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Analyze" }));
    fireEvent.click(await screen.findByRole("tab", { name: "Ask the tutor" }));

    fireEvent.change(screen.getByPlaceholderText("Ask about this project…"), {
      target: { value: "Should I use **useMemo**?" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Send" }));

    expect(await screen.findByText("memoization")).toHaveProperty(
      "tagName",
      "STRONG"
    );
    expect(screen.getByText("Should I use **useMemo**?")).toBeInTheDocument();
  });

  it("generates questions only on request and keeps them when changing tabs", async () => {
    fetchMock.mockImplementation((_url: string, init?: RequestInit) => {
      const body = JSON.parse((init?.body as string) || "{}");
      if (body.action === "analyze") {
        return mockResponse({ analysis: SAMPLE_ANALYSIS });
      }
      if (body.action === "questions") {
        return mockResponse({ questions: SAMPLE_QUESTIONS });
      }
      return mockResponse({});
    });

    renderWithIntl(<ProjectTutorClient />);

    const input = screen.getByLabelText("GitHub repository URL");
    fireEvent.change(input, {
      target: { value: "https://github.com/facebook/react" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Analyze" }));

    const questionsTab = await screen.findByRole("tab", {
      name: "Interview questions",
    });
    fireEvent.click(questionsTab);

    expect(questionsTab).toHaveAttribute("aria-selected", "true");
    expect(fetchMock).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole("button", { name: "Generate questions" }));

    expect(
      await screen.findByRole("heading", { level: 2, name: "Warm-up" })
    ).toBeInTheDocument();
    expect(
      screen.getByRole("heading", { level: 2, name: "Core" })
    ).toBeInTheDocument();
    expect(
      screen.getByRole("heading", { level: 2, name: "Deep dive" })
    ).toBeInTheDocument();

    expect(
      screen.getByText(
        "What is the difference between state and props in React?"
      )
    ).toBeInTheDocument();
    expect(
      screen.getByText("How does React's virtual DOM diffing algorithm work?")
    ).toBeInTheDocument();
    expect(
      screen.getByText(
        "Explain how React Fiber achieves incremental rendering and concurrency."
      )
    ).toBeInTheDocument();

    fireEvent.click(screen.getByRole("tab", { name: "Overview" }));
    expect(screen.getByText(SAMPLE_ANALYSIS)).toBeInTheDocument();
    fireEvent.click(questionsTab);
    expect(screen.getByText(SAMPLE_QUESTIONS.easy[0])).toBeInTheDocument();
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("keeps the questions action available when the overview is empty", async () => {
    fetchMock.mockImplementation((_url: string, init?: RequestInit) => {
      const body = JSON.parse((init?.body as string) || "{}");
      if (body.action === "analyze") {
        return mockResponse({ analysis: "" });
      }
      if (body.action === "questions") {
        return mockResponse({ questions: null });
      }
      return mockResponse({});
    });

    renderWithIntl(<ProjectTutorClient />);

    const input = screen.getByLabelText("GitHub repository URL");
    fireEvent.change(input, {
      target: { value: "https://github.com/empty/repo" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Analyze" }));

    expect(
      await screen.findByText("No overview was generated for this repository.")
    ).toBeInTheDocument();
    fireEvent.click(screen.getByRole("tab", { name: "Interview questions" }));
    expect(
      screen.getByRole("button", { name: "Generate questions" })
    ).toBeEnabled();
  });

  it("offers a retry when question generation returns no questions", async () => {
    fetchMock.mockImplementation((_url: string, init?: RequestInit) => {
      const body = JSON.parse((init?.body as string) || "{}");
      if (body.action === "analyze") {
        return mockResponse({ analysis: "Analysis only." });
      }
      if (body.action === "questions") {
        return mockResponse({ questions: null });
      }
      return mockResponse({});
    });

    renderWithIntl(<ProjectTutorClient />);

    const input = screen.getByLabelText("GitHub repository URL");
    fireEvent.change(input, {
      target: { value: "https://github.com/partial/repo" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Analyze" }));

    const questionsTab = await screen.findByRole("tab", {
      name: "Interview questions",
    });
    fireEvent.click(questionsTab);
    fireEvent.click(screen.getByRole("button", { name: "Generate questions" }));

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "No questions were generated for this repository."
    );
    expect(
      screen.getByRole("button", { name: "Retry questions" })
    ).toBeEnabled();
  });

  it("retries a failed questions request without losing the overview", async () => {
    const repoUrl = "https://github.com/example/project";
    fetchMock
      .mockImplementationOnce(() => mockResponse({ analysis: SAMPLE_ANALYSIS }))
      .mockImplementationOnce(() =>
        mockResponse({ error: "Temporary failure" }, 503)
      )
      .mockImplementationOnce(() =>
        mockResponse({ questions: SAMPLE_QUESTIONS })
      );

    renderWithIntl();
    fireEvent.change(screen.getByLabelText("GitHub repository URL"), {
      target: { value: repoUrl },
    });
    fireEvent.click(screen.getByRole("button", { name: "Analyze" }));
    expect(await screen.findByText(SAMPLE_ANALYSIS)).toBeInTheDocument();

    const questionsTab = screen.getByRole("tab", {
      name: "Interview questions",
    });
    fireEvent.click(questionsTab);
    fireEvent.click(screen.getByRole("button", { name: "Generate questions" }));
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Temporary failure"
    );

    fireEvent.click(screen.getByRole("tab", { name: "Overview" }));
    expect(screen.getByText(SAMPLE_ANALYSIS)).toBeInTheDocument();
    fireEvent.click(questionsTab);
    fireEvent.click(screen.getByRole("button", { name: "Retry questions" }));

    expect(
      await screen.findByText(SAMPLE_QUESTIONS.easy[0])
    ).toBeInTheDocument();
    expect(
      fetchMock.mock.calls.map(([, init]) => JSON.parse(init.body))
    ).toEqual([
      { repoUrl, action: "analyze" },
      { repoUrl, action: "questions" },
      { repoUrl, action: "questions" },
    ]);
  });

  it("ignores questions that return after switching to another repository", async () => {
    const oldQuestions = Promise.withResolvers<Response>();
    fetchMock
      .mockImplementationOnce(() =>
        mockResponse({ analysis: "First overview" })
      )
      .mockReturnValueOnce(oldQuestions.promise)
      .mockImplementationOnce(() =>
        mockResponse({ analysis: "Second overview" })
      );

    renderWithIntl();
    const input = screen.getByLabelText("GitHub repository URL");
    fireEvent.change(input, {
      target: { value: "https://github.com/example/first" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Analyze" }));
    fireEvent.click(
      await screen.findByRole("tab", { name: "Interview questions" })
    );
    fireEvent.click(screen.getByRole("button", { name: "Generate questions" }));
    expect(
      screen.getByRole("button", { name: "Generating questions…" })
    ).toBeDisabled();

    const { signal } = fetchMock.mock.calls[1][1] as RequestInit;
    fireEvent.change(input, {
      target: { value: "https://github.com/example/second" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Analyze" }));
    expect(await screen.findByText("Second overview")).toBeInTheDocument();
    expect(signal?.aborted).toBe(true);

    await act(async () => {
      oldQuestions.resolve(await mockResponse({ questions: SAMPLE_QUESTIONS }));
    });
    fireEvent.click(screen.getByRole("tab", { name: "Interview questions" }));
    expect(
      screen.queryByText(SAMPLE_QUESTIONS.easy[0])
    ).not.toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Generate questions" })
    ).toBeEnabled();
  });

  it.each([200, 503])(
    "keeps the new repository's chat isolated when the previous chat returns %i",
    async (status) => {
      const first = "https://github.com/example/first";
      const second = "https://github.com/example/second";
      const oldReply = Promise.withResolvers<Response>();
      const newReply = Promise.withResolvers<Response>();
      fetchMock.mockImplementation((_url: string, init: RequestInit) => {
        const { action, repoUrl } = JSON.parse(init.body as string);
        if (action === "chat") {
          return repoUrl === first ? oldReply.promise : newReply.promise;
        }
        return mockResponse(
          action === "analyze"
            ? { analysis: repoUrl }
            : { questions: SAMPLE_QUESTIONS }
        );
      });
      renderWithIntl();

      async function askIn(repoUrl: string, question: string) {
        fireEvent.change(screen.getByLabelText("GitHub repository URL"), {
          target: { value: repoUrl },
        });
        fireEvent.click(screen.getByRole("button", { name: "Analyze" }));
        await screen.findByText(repoUrl);
        fireEvent.click(screen.getByRole("tab", { name: "Ask the tutor" }));
        fireEvent.change(screen.getByLabelText("Your question"), {
          target: { value: question },
        });
        fireEvent.click(screen.getByRole("button", { name: "Send" }));
      }

      await askIn(first, "How does the first project work?");
      await askIn(second, "How does the second project work?");
      // Complete the old request while the new repository is waiting for its answer.
      await act(async () => {
        oldReply.resolve(
          await mockResponse(
            status === 200
              ? { answer: "First project answer" }
              : { error: "First project error" },
            status
          )
        );
      });
      expect(
        screen.queryByText(/First project (answer|error)/)
      ).not.toBeInTheDocument();
      expect(screen.getByText("Thinking…")).toBeInTheDocument();
      newReply.resolve(await mockResponse({ answer: "Second project answer" }));
      expect(
        await screen.findByText("Second project answer")
      ).toBeInTheDocument();
    }
  );

  it("supports interactive chat with the project tutor", async () => {
    fetchMock.mockImplementation((_url: string, init?: RequestInit) => {
      const body = JSON.parse((init?.body as string) || "{}");
      if (body.action === "analyze") {
        return mockResponse({ analysis: SAMPLE_ANALYSIS });
      }
      if (body.action === "questions") {
        return mockResponse({ questions: SAMPLE_QUESTIONS });
      }
      if (body.action === "chat") {
        return mockResponse({
          answer:
            "React Fiber uses linked-list fibers to pause and resume work units.",
        });
      }
      return mockResponse({});
    });

    renderWithIntl(<ProjectTutorClient />);

    // Analyze first
    const repoInput = screen.getByLabelText("GitHub repository URL");
    fireEvent.change(repoInput, {
      target: { value: "https://github.com/facebook/react" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Analyze" }));

    const chatTab = await screen.findByRole("tab", { name: "Ask the tutor" });
    fireEvent.click(chatTab);

    expect(chatTab).toHaveAttribute("aria-selected", "true");
    expect(
      screen.getByText(
        "Ask about design decisions, trade-offs or how a part of the project works."
      )
    ).toBeInTheDocument();

    const chatInput = screen.getByPlaceholderText("Ask about this project…");
    const sendButton = screen.getByRole("button", { name: "Send" });

    // Send button disabled when empty
    expect(sendButton).toBeDisabled();

    // Type a question
    fireEvent.change(chatInput, {
      target: { value: "How does Fiber pause and resume work?" },
    });
    expect(sendButton).not.toBeDisabled();

    // Submit question
    fireEvent.click(sendButton);

    // Question appears in chat history
    expect(
      screen.getByText("How does Fiber pause and resume work?")
    ).toBeInTheDocument();

    // Response arrives
    await waitFor(() => {
      expect(
        screen.getByText(
          "React Fiber uses linked-list fibers to pause and resume work units."
        )
      ).toBeInTheDocument();
    });

    // Chat input cleared
    expect(chatInput).toHaveValue("");
    expect(sendButton).toBeDisabled();

    // Verify postTutor parameters
    expect(fetchMock).toHaveBeenCalledWith(
      "/api/project-tutor",
      expect.objectContaining({
        method: "POST",
        body: JSON.stringify({
          repoUrl: "https://github.com/facebook/react",
          action: "chat",
          question: "How does Fiber pause and resume work?",
          history: [],
        }),
      })
    );
  });

  it("handles chat errors gracefully by adding the error message as AI response", async () => {
    fetchMock.mockImplementation((_url: string, init?: RequestInit) => {
      const body = JSON.parse((init?.body as string) || "{}");
      if (body.action === "analyze") {
        return mockResponse({ analysis: SAMPLE_ANALYSIS });
      }
      if (body.action === "questions") {
        return mockResponse({ questions: SAMPLE_QUESTIONS });
      }
      if (body.action === "chat") {
        return mockResponse(
          { error: "AI rate limit exceeded. Please wait a moment." },
          429
        );
      }
      return mockResponse({});
    });

    renderWithIntl(<ProjectTutorClient />);

    const repoInput = screen.getByLabelText("GitHub repository URL");
    fireEvent.change(repoInput, {
      target: { value: "https://github.com/facebook/react" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Analyze" }));

    const chatTab = await screen.findByRole("tab", { name: "Ask the tutor" });
    fireEvent.click(chatTab);

    const chatInput = screen.getByPlaceholderText("Ask about this project…");
    fireEvent.change(chatInput, { target: { value: "Tell me more" } });
    fireEvent.click(screen.getByRole("button", { name: "Send" }));

    await waitFor(() => {
      expect(
        screen.getByText("AI rate limit exceeded. Please wait a moment.")
      ).toBeInTheDocument();
    });
  });

  it("handles fallback chat response when no answer is returned", async () => {
    fetchMock.mockImplementation((_url: string, init?: RequestInit) => {
      const body = JSON.parse((init?.body as string) || "{}");
      if (body.action === "analyze") {
        return mockResponse({ analysis: SAMPLE_ANALYSIS });
      }
      if (body.action === "questions") {
        return mockResponse({ questions: SAMPLE_QUESTIONS });
      }
      if (body.action === "chat") {
        return mockResponse({});
      }
      return mockResponse({});
    });

    renderWithIntl(<ProjectTutorClient />);

    const repoInput = screen.getByLabelText("GitHub repository URL");
    fireEvent.change(repoInput, {
      target: { value: "https://github.com/facebook/react" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Analyze" }));

    const chatTab = await screen.findByRole("tab", { name: "Ask the tutor" });
    fireEvent.click(chatTab);

    const chatInput = screen.getByPlaceholderText("Ask about this project…");
    fireEvent.change(chatInput, { target: { value: "Any thoughts?" } });
    fireEvent.click(screen.getByRole("button", { name: "Send" }));

    await waitFor(() => {
      expect(screen.getByText("No response.")).toBeInTheDocument();
    });
  });

  describe("interview answer practice", () => {
    const REPO_URL = "https://github.com/facebook/react";

    async function setupQuestions(
      practiceHandler?: (
        body: Record<string, unknown>,
        init?: RequestInit
      ) => Promise<Response>
    ) {
      fetchMock.mockImplementation((_url: string, init?: RequestInit) => {
        const body = JSON.parse((init?.body as string) || "{}");
        if (body.action === "analyze") {
          return mockResponse({ analysis: SAMPLE_ANALYSIS });
        }
        if (body.action === "questions") {
          return mockResponse({ questions: SAMPLE_QUESTIONS });
        }
        if (body.action === "practice" && practiceHandler) {
          return practiceHandler(body, init);
        }
        return mockResponse({});
      });

      renderWithIntl(<ProjectTutorClient />);
      fireEvent.change(screen.getByLabelText("GitHub repository URL"), {
        target: { value: REPO_URL },
      });
      fireEvent.click(screen.getByRole("button", { name: "Analyze" }));
      fireEvent.click(
        await screen.findByRole("tab", { name: "Interview questions" })
      );
      fireEvent.click(
        screen.getByRole("button", { name: "Generate questions" })
      );
      await screen.findByText(SAMPLE_QUESTIONS.easy[0]);
    }

    function questionItem(text: string): HTMLElement {
      const item = screen.getByText(text).closest("li");
      if (!item) throw new Error(`Question item not found for: ${text}`);
      return item;
    }

    it("renders Practice answer action per question, opens/closes form, and enforces character limit", async () => {
      await setupQuestions();

      const firstItem = questionItem(SAMPLE_QUESTIONS.easy[0]);
      const toggleBtn = within(firstItem).getByRole("button", {
        name: "Practice answer",
      });
      expect(toggleBtn).toHaveAttribute("aria-expanded", "false");

      // Open answer form inside the card's px-frame
      fireEvent.click(toggleBtn);
      expect(
        within(firstItem).getByRole("button", { name: "Hide practice" })
      ).toHaveAttribute("aria-expanded", "true");
      expect(firstItem.closest("section")).toHaveClass("px-frame");

      const textarea = within(firstItem).getByLabelText("Your answer");
      expect(textarea).toHaveAttribute("maxlength", "2000");
      expect(
        within(firstItem).getByText("0 / 2000 characters")
      ).toBeInTheDocument();
      expect(
        within(firstItem).getByRole("button", { name: "Check answer" })
      ).toBeDisabled();

      // Clamps over-limit text and updates live character counter
      fireEvent.change(textarea, { target: { value: "a".repeat(2050) } });
      expect((textarea as HTMLTextAreaElement).value).toHaveLength(2000);
      expect(
        within(firstItem).getByText("2000 / 2000 characters")
      ).toBeInTheDocument();

      // Close and reopen preserves draft
      fireEvent.click(
        within(firstItem).getByRole("button", { name: "Hide practice" })
      );
      expect(
        within(firstItem).queryByLabelText("Your answer")
      ).not.toBeInTheDocument();

      fireEvent.click(
        within(firstItem).getByRole("button", { name: "Practice answer" })
      );
      expect(
        (within(firstItem).getByLabelText("Your answer") as HTMLTextAreaElement)
          .value
      ).toHaveLength(2000);
    });

    it("submits answer to /api/project-tutor and renders strengths, improvements, verified evidence links, and unverifiable claims", async () => {
      await setupQuestions(async () =>
        mockResponse({
          feedback: {
            strengths: ["Distinguishes mutable state from read-only props."],
            improvements: ["Give a concrete component example."],
            evidence: [
              {
                path: "src/ReactHooks.ts",
                lineStart: 10,
                lineEnd: 20,
                reason: "Defines useState.",
                url: "https://github.com/facebook/react/blob/main/src/ReactHooks.ts#L10-L20",
              },
              {
                path: "src/NoUrl.ts",
                reason: "Mentioned without server URL.",
              },
            ],
            unverifiableClaims: [
              "Claims state updates always batch synchronously.",
            ],
          },
        })
      );

      const item = questionItem(SAMPLE_QUESTIONS.easy[0]);
      fireEvent.click(
        within(item).getByRole("button", { name: "Practice answer" })
      );
      fireEvent.change(within(item).getByLabelText("Your answer"), {
        target: { value: "State is internal; props are passed from parents." },
      });
      fireEvent.click(
        within(item).getByRole("button", { name: "Check answer" })
      );

      expect(
        await within(item).findByText(
          "Distinguishes mutable state from read-only props."
        )
      ).toBeInTheDocument();
      expect(
        within(item).getByText("Give a concrete component example.")
      ).toBeInTheDocument();
      expect(
        within(item).getByText(
          "Claims state updates always batch synchronously."
        )
      ).toBeInTheDocument();

      // Validated server URL renders as an external link; missing URL renders unlinked code.
      const link = within(item).getByRole("link", {
        name: "src/ReactHooks.ts#L10-L20",
      });
      expect(link).toHaveAttribute(
        "href",
        "https://github.com/facebook/react/blob/main/src/ReactHooks.ts#L10-L20"
      );
      expect(link).toHaveAttribute("rel", "noopener noreferrer");

      expect(within(item).getByText("src/NoUrl.ts")).toBeInTheDocument();
      expect(
        within(item).queryByRole("link", { name: "src/NoUrl.ts" })
      ).not.toBeInTheDocument();

      expect(JSON.parse(fetchMock.mock.calls[2][1].body as string)).toEqual({
        repoUrl: REPO_URL,
        action: "practice",
        interviewQuestion: SAMPLE_QUESTIONS.easy[0],
        answer: "State is internal; props are passed from parents.",
      });
    });

    it("shows loading state, disables button, and prevents duplicate simultaneous submissions", async () => {
      const pending = Promise.withResolvers<Response>();
      await setupQuestions(() => pending.promise);

      const item = questionItem(SAMPLE_QUESTIONS.easy[0]);
      fireEvent.click(
        within(item).getByRole("button", { name: "Practice answer" })
      );
      fireEvent.change(within(item).getByLabelText("Your answer"), {
        target: { value: "State lives inside the component." },
      });

      const submitBtn = within(item).getByRole("button", {
        name: "Check answer",
      });
      fireEvent.click(submitBtn);
      expect(within(item).getByLabelText("Your answer")).toBeDisabled();
      expect(
        within(item).getByRole("button", { name: "Checking answer…" })
      ).toBeDisabled();

      // Attempt duplicate submit directly on the form while pending
      fireEvent.submit(submitBtn.closest("form")!);
      expect(
        fetchMock.mock.calls.filter(([, init]) => {
          const b = JSON.parse((init?.body as string) || "{}");
          return b.action === "practice";
        })
      ).toHaveLength(1);

      pending.resolve(
        await mockResponse({
          feedback: {
            strengths: ["Clear and accurate."],
            improvements: [],
            evidence: [],
            unverifiableClaims: [],
          },
        })
      );

      expect(
        await within(item).findByText("Clear and accurate.")
      ).toBeInTheDocument();
      expect(within(item).getByLabelText("Your answer")).toBeEnabled();
      expect(
        within(item).getByRole("button", { name: "Check answer" })
      ).toBeEnabled();
    });

    it("shows validation error on blank submit and handles 429 quota exhaustion and 503 errors", async () => {
      await setupQuestions(async (body) => {
        if (String(body.answer).includes("quota")) {
          return mockResponse(
            { error: "AI usage limit reached. Please try again later." },
            429
          );
        }
        return mockResponse(
          { error: "The tutor is unavailable right now." },
          503
        );
      });

      const item = questionItem(SAMPLE_QUESTIONS.easy[0]);
      fireEvent.click(
        within(item).getByRole("button", { name: "Practice answer" })
      );

      // Submit blank form
      fireEvent.change(within(item).getByLabelText("Your answer"), {
        target: { value: "   " },
      });
      fireEvent.submit(
        within(item)
          .getByRole("button", { name: "Check answer" })
          .closest("form")!
      );
      expect(within(item).getByRole("alert")).toHaveTextContent(
        "Write an answer before checking."
      );
      expect(
        fetchMock.mock.calls.filter(
          ([, init]) =>
            JSON.parse((init?.body as string) || "{}").action === "practice"
        )
      ).toHaveLength(0);

      // 429 quota exhaustion
      fireEvent.change(within(item).getByLabelText("Your answer"), {
        target: { value: "trigger quota" },
      });
      fireEvent.click(
        within(item).getByRole("button", { name: "Check answer" })
      );
      expect(await within(item).findByRole("alert")).toHaveTextContent(
        "Rate limit exceeded. Try again later."
      );

      // 503 tutor unavailable
      fireEvent.change(within(item).getByLabelText("Your answer"), {
        target: { value: "trigger outage" },
      });
      fireEvent.click(
        within(item).getByRole("button", { name: "Check answer" })
      );
      expect(await within(item).findByRole("alert")).toHaveTextContent(
        "The tutor is unavailable right now."
      );
    });

    it("keeps state independent across multiple questions and replaces feedback on resubmission", async () => {
      let attempt = 0;
      await setupQuestions(async (body) => {
        if (body.interviewQuestion === SAMPLE_QUESTIONS.easy[0]) {
          attempt += 1;
          return mockResponse({
            feedback: {
              strengths: [`First question attempt ${attempt}`],
              improvements: [],
              evidence: [],
              unverifiableClaims: [],
            },
          });
        }
        return mockResponse({
          feedback: {
            strengths: ["Second question feedback"],
            improvements: [],
            evidence: [],
            unverifiableClaims: [],
          },
        });
      });

      const item1 = questionItem(SAMPLE_QUESTIONS.easy[0]);
      const item2 = questionItem(SAMPLE_QUESTIONS.medium[0]);

      fireEvent.click(
        within(item1).getByRole("button", { name: "Practice answer" })
      );
      fireEvent.change(within(item1).getByLabelText("Your answer"), {
        target: { value: "Answer one v1" },
      });
      fireEvent.click(
        within(item1).getByRole("button", { name: "Check answer" })
      );
      expect(
        await within(item1).findByText("First question attempt 1")
      ).toBeInTheDocument();

      fireEvent.click(
        within(item2).getByRole("button", { name: "Practice answer" })
      );
      fireEvent.change(within(item2).getByLabelText("Your answer"), {
        target: { value: "Answer two" },
      });
      fireEvent.click(
        within(item2).getByRole("button", { name: "Check answer" })
      );
      expect(
        await within(item2).findByText("Second question feedback")
      ).toBeInTheDocument();

      // Resubmit question 1: replaces attempt 1 with attempt 2 without touching question 2.
      fireEvent.change(within(item1).getByLabelText("Your answer"), {
        target: { value: "Answer one v2" },
      });
      fireEvent.click(
        within(item1).getByRole("button", { name: "Check answer" })
      );
      expect(
        await within(item1).findByText("First question attempt 2")
      ).toBeInTheDocument();
      expect(
        within(item1).queryByText("First question attempt 1")
      ).not.toBeInTheDocument();
      expect(
        within(item2).getByText("Second question feedback")
      ).toBeInTheDocument();
    });

    it("aborts in-flight practice requests and ignores stale responses after repository switching", async () => {
      const pendingPractice = Promise.withResolvers<Response>();
      await setupQuestions(() => pendingPractice.promise);

      const item = questionItem(SAMPLE_QUESTIONS.easy[0]);
      fireEvent.click(
        within(item).getByRole("button", { name: "Practice answer" })
      );
      fireEvent.change(within(item).getByLabelText("Your answer"), {
        target: { value: "Old repo answer" },
      });
      fireEvent.click(
        within(item).getByRole("button", { name: "Check answer" })
      );

      const practiceCall = fetchMock.mock.calls.find(
        ([, init]) =>
          JSON.parse((init?.body as string) || "{}").action === "practice"
      );
      const signal = (practiceCall?.[1] as RequestInit | undefined)?.signal;
      expect(signal?.aborted).toBe(false);

      // Switch repositories and re-analyze
      fireEvent.change(screen.getByLabelText("GitHub repository URL"), {
        target: { value: "https://github.com/vercel/next.js" },
      });
      fireEvent.click(screen.getByRole("button", { name: "Analyze" }));
      expect(await screen.findByText(SAMPLE_ANALYSIS)).toBeInTheDocument();
      expect(signal?.aborted).toBe(true);

      // Even if old promise resolves later, outdated feedback never renders.
      await act(async () => {
        pendingPractice.resolve(
          await mockResponse({
            feedback: {
              strengths: ["Stale old-repo feedback"],
              improvements: [],
              evidence: [],
              unverifiableClaims: [],
            },
          })
        );
      });

      fireEvent.click(screen.getByRole("tab", { name: "Interview questions" }));
      fireEvent.click(
        screen.getByRole("button", { name: "Generate questions" })
      );
      await screen.findByText(SAMPLE_QUESTIONS.easy[0]);
      expect(
        screen.queryByText("Stale old-repo feedback")
      ).not.toBeInTheDocument();
    });

    it("aborts in-flight practice requests on unmount without displaying outdated feedback", async () => {
      const pendingPractice = Promise.withResolvers<Response>();
      await setupQuestions(() => pendingPractice.promise);

      const item = questionItem(SAMPLE_QUESTIONS.easy[0]);
      fireEvent.click(
        within(item).getByRole("button", { name: "Practice answer" })
      );
      fireEvent.change(within(item).getByLabelText("Your answer"), {
        target: { value: "In-flight answer" },
      });
      fireEvent.click(
        within(item).getByRole("button", { name: "Check answer" })
      );

      const practiceCall = fetchMock.mock.calls.find(
        ([, init]) =>
          JSON.parse((init?.body as string) || "{}").action === "practice"
      );
      const signal = (practiceCall?.[1] as RequestInit | undefined)?.signal;
      expect(signal?.aborted).toBe(false);

      cleanup();
      expect(signal?.aborted).toBe(true);

      await act(async () => {
        pendingPractice.resolve(
          await mockResponse({
            feedback: {
              strengths: ["Outdated feedback"],
              improvements: [],
              evidence: [],
              unverifiableClaims: [],
            },
          })
        );
      });
      expect(screen.queryByText("Outdated feedback")).not.toBeInTheDocument();
    });

    it("clears stale feedback when editing a reviewed answer while keeping drafts and other questions intact", async () => {
      await setupQuestions(async (body) =>
        mockResponse({
          feedback: {
            strengths:
              body.interviewQuestion === SAMPLE_QUESTIONS.easy[0]
                ? ["Reviewed Q1"]
                : ["Reviewed Q2"],
            improvements: [],
            evidence: [],
            unverifiableClaims: [],
          },
        })
      );

      const item1 = questionItem(SAMPLE_QUESTIONS.easy[0]);
      const item2 = questionItem(SAMPLE_QUESTIONS.medium[0]);

      fireEvent.click(
        within(item1).getByRole("button", { name: "Practice answer" })
      );
      fireEvent.change(within(item1).getByLabelText("Your answer"), {
        target: { value: "Initial Q1 answer" },
      });
      fireEvent.click(
        within(item1).getByRole("button", { name: "Check answer" })
      );
      expect(await within(item1).findByText("Reviewed Q1")).toBeInTheDocument();

      fireEvent.click(
        within(item2).getByRole("button", { name: "Practice answer" })
      );
      fireEvent.change(within(item2).getByLabelText("Your answer"), {
        target: { value: "Initial Q2 answer" },
      });
      fireEvent.click(
        within(item2).getByRole("button", { name: "Check answer" })
      );
      expect(await within(item2).findByText("Reviewed Q2")).toBeInTheDocument();

      // Editing Q1 clears Q1 feedback without affecting Q2 feedback
      fireEvent.change(within(item1).getByLabelText("Your answer"), {
        target: { value: "Updated Q1 draft" },
      });
      expect(within(item1).queryByText("Reviewed Q1")).not.toBeInTheDocument();
      expect(within(item2).getByText("Reviewed Q2")).toBeInTheDocument();

      // Closing and reopening preserves the edited draft
      fireEvent.click(
        within(item1).getByRole("button", { name: "Hide practice" })
      );
      fireEvent.click(
        within(item1).getByRole("button", { name: "Practice answer" })
      );
      expect(within(item1).getByLabelText("Your answer")).toHaveValue(
        "Updated Q1 draft"
      );
    });

    it.each([
      {
        label: "non-string strengths",
        feedback: {
          strengths: [123],
          improvements: [],
          evidence: [],
          unverifiableClaims: [],
        },
      },
      {
        label: "empty evidence path",
        feedback: {
          strengths: ["Good"],
          improvements: [],
          evidence: [{ path: "   " }],
          unverifiableClaims: [],
        },
      },
      {
        label: "invalid lineStart integer",
        feedback: {
          strengths: ["Good"],
          improvements: [],
          evidence: [{ path: "src/app.ts", lineStart: 0 }],
          unverifiableClaims: [],
        },
      },
      {
        label: "non-integer lineEnd",
        feedback: {
          strengths: ["Good"],
          improvements: [],
          evidence: [{ path: "src/app.ts", lineStart: 1, lineEnd: 2.5 }],
          unverifiableClaims: [],
        },
      },
      {
        label: "lineEnd without lineStart",
        feedback: {
          strengths: ["Good"],
          improvements: [],
          evidence: [{ path: "src/app.ts", lineEnd: 5 }],
          unverifiableClaims: [],
        },
      },
      {
        label: "lineEnd less than lineStart",
        feedback: {
          strengths: ["Good"],
          improvements: [],
          evidence: [{ path: "src/app.ts", lineStart: 10, lineEnd: 5 }],
          unverifiableClaims: [],
        },
      },
      {
        label: "non-github.com URL hostname",
        feedback: {
          strengths: ["Good"],
          improvements: [],
          evidence: [
            {
              path: "src/app.ts",
              url: "https://github.com.evil.com/facebook/react/blob/main/src/app.ts",
            },
          ],
          unverifiableClaims: [],
        },
      },
      {
        label: "non-HTTPS URL scheme",
        feedback: {
          strengths: ["Good"],
          improvements: [],
          evidence: [
            {
              path: "src/app.ts",
              url: "http://github.com/facebook/react/blob/main/src/app.ts",
            },
          ],
          unverifiableClaims: [],
        },
      },
    ])(
      "rejects malformed feedback object ($label) without rendering invalid data",
      async ({ feedback }) => {
        await setupQuestions(async () => mockResponse({ feedback }));

        const item = questionItem(SAMPLE_QUESTIONS.easy[0]);
        fireEvent.click(
          within(item).getByRole("button", { name: "Practice answer" })
        );
        fireEvent.change(within(item).getByLabelText("Your answer"), {
          target: { value: "Valid answer text" },
        });
        fireEvent.click(
          within(item).getByRole("button", { name: "Check answer" })
        );

        expect(await within(item).findByRole("alert")).toHaveTextContent(
          "Could not review your answer. Please try again."
        );
        expect(within(item).queryByText("Good")).not.toBeInTheDocument();
        expect(within(item).queryByText("src/app.ts")).not.toBeInTheDocument();
        expect(within(item).queryByRole("link")).not.toBeInTheDocument();
      }
    );

    it("displays the translated fallback error on network failure and Unauthorized on 401", async () => {
      let mode: "network" | "auth" = "network";
      await setupQuestions(async () => {
        if (mode === "network") {
          return Promise.reject(new TypeError("Failed to fetch"));
        }
        return mockResponse({ error: "Unauthorized" }, 401);
      });

      const item = questionItem(SAMPLE_QUESTIONS.easy[0]);
      fireEvent.click(
        within(item).getByRole("button", { name: "Practice answer" })
      );
      fireEvent.change(within(item).getByLabelText("Your answer"), {
        target: { value: "Attempt during network drop" },
      });
      fireEvent.click(
        within(item).getByRole("button", { name: "Check answer" })
      );

      expect(await within(item).findByRole("alert")).toHaveTextContent(
        "Could not review your answer. Please try again."
      );

      mode = "auth";
      fireEvent.change(within(item).getByLabelText("Your answer"), {
        target: { value: "Attempt with expired session" },
      });
      fireEvent.click(
        within(item).getByRole("button", { name: "Check answer" })
      );

      expect(await within(item).findByRole("alert")).toHaveTextContent(
        "Unauthorized"
      );
    });

    it("aborts outstanding practice requests when generating a replacement question set", async () => {
      const REPLACEMENT_QUESTIONS = {
        easy: ["Replacement warm-up question"],
        medium: ["Replacement core question"],
        advanced: ["Replacement deep-dive question"],
      };
      let questionGenerationCount = 0;
      const pendingPractice = Promise.withResolvers<Response>();

      fetchMock.mockImplementation((_url: string, init?: RequestInit) => {
        const body = JSON.parse((init?.body as string) || "{}");
        if (body.action === "analyze") {
          return mockResponse({ analysis: SAMPLE_ANALYSIS });
        }
        if (body.action === "questions") {
          questionGenerationCount += 1;
          return mockResponse({
            questions:
              questionGenerationCount === 1
                ? SAMPLE_QUESTIONS
                : REPLACEMENT_QUESTIONS,
          });
        }
        if (body.action === "practice") {
          return pendingPractice.promise;
        }
        return mockResponse({});
      });

      renderWithIntl(<ProjectTutorClient />);
      fireEvent.change(screen.getByLabelText("GitHub repository URL"), {
        target: { value: REPO_URL },
      });
      fireEvent.click(screen.getByRole("button", { name: "Analyze" }));
      fireEvent.click(
        await screen.findByRole("tab", { name: "Interview questions" })
      );
      fireEvent.click(
        screen.getByRole("button", { name: "Generate questions" })
      );
      await screen.findByText(SAMPLE_QUESTIONS.easy[0]);

      const firstItem = questionItem(SAMPLE_QUESTIONS.easy[0]);
      fireEvent.click(
        within(firstItem).getByRole("button", { name: "Practice answer" })
      );
      fireEvent.change(within(firstItem).getByLabelText("Your answer"), {
        target: { value: "In-flight answer before new questions" },
      });
      fireEvent.click(
        within(firstItem).getByRole("button", { name: "Check answer" })
      );

      const practiceCall = fetchMock.mock.calls.find(
        ([, init]) =>
          JSON.parse((init?.body as string) || "{}").action === "practice"
      );
      const signal = (practiceCall?.[1] as RequestInit | undefined)?.signal;
      expect(signal?.aborted).toBe(false);

      // Re-analyze and generate a replacement question set while practice is in flight.
      fireEvent.click(screen.getByRole("button", { name: "Analyze" }));
      fireEvent.click(
        await screen.findByRole("tab", { name: "Interview questions" })
      );
      expect(signal?.aborted).toBe(true);

      fireEvent.click(
        screen.getByRole("button", { name: "Generate questions" })
      );
      await screen.findByText(REPLACEMENT_QUESTIONS.easy[0]);

      await act(async () => {
        pendingPractice.resolve(
          await mockResponse({
            feedback: {
              strengths: ["Stale feedback for old question set"],
              improvements: [],
              evidence: [],
              unverifiableClaims: [],
            },
          })
        );
      });

      const replacementItem = questionItem(REPLACEMENT_QUESTIONS.easy[0]);
      expect(
        within(replacementItem).getByRole("button", { name: "Practice answer" })
      ).toHaveAttribute("aria-expanded", "false");
      expect(
        screen.queryByText("Stale feedback for old question set")
      ).not.toBeInTheDocument();
    });
  });
});
