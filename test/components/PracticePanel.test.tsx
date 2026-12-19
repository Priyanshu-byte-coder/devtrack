import React from "react";
import "@testing-library/jest-dom/vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { afterEach, describe, expect, it, vi } from "vitest";
import enMessages from "../../messages/en.json";
import PracticePanel, {
  EMPTY_PRACTICE_ENTRY,
  type PracticePanelProps,
} from "../../src/components/PracticePanel";

function renderPanel(overrides: Partial<PracticePanelProps> = {}) {
  const props: PracticePanelProps = {
    level: "easy",
    index: 0,
    question: "How does state differ from props?",
    entry: EMPTY_PRACTICE_ENTRY,
    onToggle: vi.fn(),
    onDraftChange: vi.fn(),
    onSubmit: vi.fn(),
    ...overrides,
  };
  return {
    ...render(
      <NextIntlClientProvider locale="en" messages={enMessages}>
        <PracticePanel {...props} />
      </NextIntlClientProvider>
    ),
    props,
  };
}

describe("PracticePanel", () => {
  afterEach(() => {
    cleanup();
  });

  it("renders question row with mobile-wrapping layout and accessible toggle controls", () => {
    const { props } = renderPanel();

    const questionText = screen.getByText(props.question);
    expect(questionText.className).toContain("min-w-[min(100%,14rem)]");
    expect(questionText.className).toContain("flex-1");
    expect(questionText.className).toContain("break-words");

    const toggle = screen.getByRole("button", { name: "Practice answer" });
    expect(toggle).toHaveAttribute("aria-expanded", "false");
    expect(toggle).toHaveAttribute("aria-controls", "practice-panel-easy-0");
    expect(toggle.className).toContain("whitespace-normal");

    fireEvent.click(toggle);
    expect(props.onToggle).toHaveBeenCalledTimes(1);
    expect(screen.queryByLabelText("Your answer")).not.toBeInTheDocument();
  });

  it("renders the open practice form, character count, draft handler, loading states, and submit handler", () => {
    const onDraftChange = vi.fn();
    const onSubmit = vi.fn();

    const { rerender } = render(
      <NextIntlClientProvider locale="en" messages={enMessages}>
        <PracticePanel
          level="medium"
          index={1}
          question="How does caching work?"
          entry={{
            ...EMPTY_PRACTICE_ENTRY,
            open: true,
            draft: "Redis caches snapshots.",
          }}
          onToggle={vi.fn()}
          onDraftChange={onDraftChange}
          onSubmit={onSubmit}
        />
      </NextIntlClientProvider>
    );

    const toggle = screen.getByRole("button", { name: "Hide practice" });
    expect(toggle).toHaveAttribute("aria-expanded", "true");

    const textarea = screen.getByLabelText("Your answer");
    expect(textarea).toHaveAttribute("id", "practice-answer-medium-1");
    expect(textarea).toHaveAttribute("maxlength", "2000");
    expect(textarea).toBeEnabled();
    expect(screen.getByText("23 / 2000 characters")).toBeInTheDocument();

    fireEvent.change(textarea, { target: { value: "Updated answer" } });
    expect(onDraftChange).toHaveBeenCalledWith("Updated answer");

    const submitBtn = screen.getByRole("button", { name: "Check answer" });
    expect(submitBtn).toBeEnabled();
    fireEvent.click(submitBtn);
    expect(onSubmit).toHaveBeenCalledTimes(1);

    rerender(
      <NextIntlClientProvider locale="en" messages={enMessages}>
        <PracticePanel
          level="medium"
          index={1}
          question="How does caching work?"
          entry={{
            ...EMPTY_PRACTICE_ENTRY,
            open: true,
            draft: "Redis caches snapshots.",
            loading: true,
          }}
          onToggle={vi.fn()}
          onDraftChange={onDraftChange}
          onSubmit={onSubmit}
        />
      </NextIntlClientProvider>
    );

    expect(screen.getByLabelText("Your answer")).toBeDisabled();
    expect(
      screen.getByRole("button", { name: "Checking answer…" })
    ).toBeDisabled();
    expect(document.getElementById("practice-panel-medium-1")).toHaveAttribute(
      "aria-busy",
      "true"
    );
  });

  it("renders error alerts and pixel-font feedback headings with verified GitHub links only", () => {
    renderPanel({
      entry: {
        open: true,
        draft: "My explanation",
        loading: false,
        error: "Rate limit exceeded. Try again later.",
        feedback: {
          strengths: ["Mentions entry point."],
          improvements: [],
          evidence: [
            {
              path: "src/index.ts",
              lineStart: 1,
              lineEnd: 5,
              reason: "Exports handler.",
              url: "https://github.com/acme/demo/blob/main/src/index.ts#L1-L5",
            },
            {
              path: "src/forged.ts",
              url: "https://evil.example/src/forged.ts",
            },
          ],
          unverifiableClaims: ["Claims zero latency."],
        },
      },
    });

    expect(screen.getByRole("alert")).toHaveTextContent(
      "Rate limit exceeded. Try again later."
    );

    for (const headingName of [
      "What you explained well",
      "What could be improved",
      "Repository evidence",
      "Claims that couldn't be verified",
    ]) {
      const heading = screen.getByRole("heading", {
        level: 3,
        name: headingName,
      });
      expect(heading.className).toContain("font-pixel");
      expect(heading.className).toContain("uppercase");
    }

    const validLink = screen.getByRole("link", { name: "src/index.ts#L1-L5" });
    expect(validLink).toHaveAttribute(
      "href",
      "https://github.com/acme/demo/blob/main/src/index.ts#L1-L5"
    );
    expect(validLink).toHaveAttribute("rel", "noopener noreferrer");

    expect(screen.getByText("src/forged.ts").tagName).toBe("CODE");
    expect(
      screen.queryByRole("link", { name: "src/forged.ts" })
    ).not.toBeInTheDocument();
  });
});
