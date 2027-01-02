import React from "react";
import "@testing-library/jest-dom/vitest";
import {
  act,
  render,
  screen,
  fireEvent,
  waitFor,
  cleanup,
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
    // Never the browser's own words.
    expect(alert).toHaveTextContent(
      "Failed to analyze repository. Please try again."
    );
    expect(alert).not.toHaveTextContent("Network connection lost");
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

  it("moves focus and selection between tabs without sending tutor requests", async () => {
    fetchMock.mockImplementationOnce(() =>
      mockResponse({ analysis: SAMPLE_ANALYSIS })
    );
    renderWithIntl();
    fireEvent.change(screen.getByLabelText("GitHub repository URL"), {
      target: { value: "https://github.com/facebook/react" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Analyze" }));

    const overview = await screen.findByRole("tab", { name: "Overview" });
    const questions = screen.getByRole("tab", { name: "Interview questions" });
    const chat = screen.getByRole("tab", { name: "Ask the tutor" });
    const revision = screen.getByRole("tab", { name: "Revision" });
    const tabs = [overview, questions, chat, revision];

    function expectActiveTab(active: HTMLElement) {
      expect(active).toHaveFocus();
      for (const tab of tabs) {
        expect(tab).toHaveAttribute("aria-selected", String(tab === active));
        expect(tab.tabIndex).toBe(tab === active ? 0 : -1);
      }
    }

    overview.focus();
    expectActiveTab(overview);
    fireEvent.keyDown(overview, { key: "ArrowRight" });
    expectActiveTab(questions);
    fireEvent.keyDown(questions, { key: "End" });
    expectActiveTab(revision);
    fireEvent.keyDown(revision, { key: "ArrowRight" });
    expectActiveTab(overview);
    fireEvent.keyDown(overview, { key: "ArrowLeft" });
    expectActiveTab(revision);
    fireEvent.keyDown(revision, { key: "ArrowLeft" });
    expectActiveTab(chat);
    fireEvent.keyDown(chat, { key: "Home" });
    expectActiveTab(overview);
    expect(fetchMock).toHaveBeenCalledTimes(1);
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

  describe("revision flashcards", () => {
    const CARDS = [
      {
        question: "What renders the tree?",
        answer: "The reconciler.",
        excerpt: "The reconciler renders the tree.",
      },
      {
        question: "Where is state kept?",
        answer: "In hooks.",
        excerpt: "State lives in hooks.",
      },
    ];

    async function openRevision(cardsBody: unknown = { cards: CARDS }) {
      fetchMock.mockImplementation((_url: string, init?: RequestInit) => {
        const body = JSON.parse((init?.body as string) || "{}");
        if (body.action === "analyze")
          return mockResponse({ analysis: SAMPLE_ANALYSIS });
        if (body.action === "flashcards") return mockResponse(cardsBody);
        return mockResponse({});
      });
      renderWithIntl();
      fireEvent.change(screen.getByLabelText("GitHub repository URL"), {
        target: { value: "https://github.com/facebook/react" },
      });
      fireEvent.click(screen.getByRole("button", { name: "Analyze" }));
      fireEvent.click(await screen.findByRole("tab", { name: "Revision" }));
    }

    it("runs a session and replays missed cards with one request", async () => {
      await openRevision();
      expect(fetchMock).toHaveBeenCalledTimes(1);
      fireEvent.click(screen.getByRole("button", { name: "Make flashcards" }));

      expect(
        await screen.findByRole("heading", { name: CARDS[0].question })
      ).toBeInTheDocument();
      expect(screen.getByText("Card 1 of 2")).toBeInTheDocument();
      expect(screen.queryByText(CARDS[0].answer)).not.toBeInTheDocument();
      const reveal = screen.getByRole("button", { name: "Show answer" });
      expect(reveal).toHaveFocus();

      fireEvent.click(reveal);
      expect(screen.getByText(CARDS[0].answer)).toBeInTheDocument();
      expect(screen.getByText(CARDS[0].excerpt)).toBeInTheDocument();
      expect(screen.getByRole("button", { name: "Got it" })).toHaveFocus();
      fireEvent.click(screen.getByRole("button", { name: "Review again" }));

      expect(screen.getByText("Card 2 of 2")).toBeInTheDocument();
      fireEvent.click(screen.getByRole("button", { name: "Show answer" }));
      fireEvent.click(screen.getByRole("button", { name: "Got it" }));

      expect(
        screen.getByText(/You got 1 of 2 cards\. 1 card to review again\./)
      ).toBeInTheDocument();
      fireEvent.click(
        screen.getByRole("button", { name: "Replay missed cards" })
      );
      expect(
        screen.getByRole("heading", { name: CARDS[0].question })
      ).toBeInTheDocument();
      expect(
        screen.getByText(/Replaying missed cards · Card 1 of 1/)
      ).toBeInTheDocument();
      fireEvent.click(screen.getByRole("button", { name: "Show answer" }));
      fireEvent.click(screen.getByRole("button", { name: "Got it" }));
      expect(screen.getByText(/Nothing left to review\./)).toBeInTheDocument();

      // Reveal, marking and replay never call the tutor again.
      const actions = fetchMock.mock.calls.map(
        ([, init]) => JSON.parse(init.body as string).action
      );
      expect(actions).toEqual(["analyze", "flashcards"]);
    });

    it("keeps progress across tabs and clears it for another repository", async () => {
      await openRevision();
      fireEvent.click(screen.getByRole("button", { name: "Make flashcards" }));
      fireEvent.click(
        await screen.findByRole("button", { name: "Show answer" })
      );

      const revisionTab = screen.getByRole("tab", { name: "Revision" });
      fireEvent.click(screen.getByRole("tab", { name: "Overview" }));
      revisionTab.focus();
      fireEvent.click(revisionTab);
      expect(screen.getByText(CARDS[0].answer)).toBeInTheDocument();
      // Opening the tab doesn't take focus away from it.
      expect(revisionTab).toHaveFocus();

      fireEvent.change(screen.getByLabelText("GitHub repository URL"), {
        target: { value: "https://github.com/vercel/next.js" },
      });
      fireEvent.click(screen.getByRole("button", { name: "Analyze" }));
      fireEvent.click(await screen.findByRole("tab", { name: "Revision" }));
      expect(
        screen.queryByRole("heading", { name: CARDS[0].question })
      ).not.toBeInTheDocument();
      expect(
        screen.getByRole("button", { name: "Make flashcards" })
      ).toBeEnabled();
    });

    it("explains when the repository has too little evidence", async () => {
      await openRevision({ cards: [] });
      fireEvent.click(screen.getByRole("button", { name: "Make flashcards" }));

      expect(await screen.findByRole("status")).toHaveTextContent(
        "don’t back up any flashcards"
      );
      expect(
        screen.getByRole("button", { name: "Retry flashcards" })
      ).toBeEnabled();
    });

    it("shows the quota error and offers a retry", async () => {
      fetchMock.mockImplementation((_url: string, init?: RequestInit) => {
        const body = JSON.parse((init?.body as string) || "{}");
        return body.action === "analyze"
          ? mockResponse({ analysis: SAMPLE_ANALYSIS })
          : mockResponse(
              { error: "AI usage limit reached. Please try again later." },
              429
            );
      });
      renderWithIntl();
      fireEvent.change(screen.getByLabelText("GitHub repository URL"), {
        target: { value: "https://github.com/facebook/react" },
      });
      fireEvent.click(screen.getByRole("button", { name: "Analyze" }));
      fireEvent.click(await screen.findByRole("tab", { name: "Revision" }));
      fireEvent.click(screen.getByRole("button", { name: "Make flashcards" }));

      expect(await screen.findByRole("alert")).toHaveTextContent(
        "You've asked a lot in a short time. Try again later."
      );
      expect(
        screen.getByRole("button", { name: "Retry flashcards" })
      ).toBeEnabled();
    });
  });
});
