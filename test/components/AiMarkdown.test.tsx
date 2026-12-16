import React from "react";
import "@testing-library/jest-dom/vitest";
import { render, screen, cleanup } from "@testing-library/react";
import { describe, it, expect, afterEach } from "vitest";
import AiMarkdown from "../../src/components/AiMarkdown";

describe("AiMarkdown", () => {
  afterEach(cleanup);

  it("renders model headings as h3/h4 without the markdown markers", () => {
    const { container } = render(
      <AiMarkdown text={"# Title\n\n## Summary\n\n### Detail\n\nBody text."} />
    );

    expect(
      screen.getByRole("heading", { level: 3, name: "Title" })
    ).toBeInTheDocument();
    expect(
      screen.getByRole("heading", { level: 3, name: "Summary" })
    ).toBeInTheDocument();
    expect(
      screen.getByRole("heading", { level: 4, name: "Detail" })
    ).toBeInTheDocument();
    expect(container.querySelector("h1, h2")).toBeNull();
    expect(container.textContent).not.toContain("#");
  });

  it("renders bold, italic, inline code and code blocks", () => {
    const { container } = render(
      <AiMarkdown
        text={
          "Uses **Next.js** and *React* via `pnpm dev`.\n\n```\npnpm install\n```"
        }
      />
    );

    expect(screen.getByText("Next.js").tagName).toBe("STRONG");
    expect(screen.getByText("React").tagName).toBe("EM");
    expect(screen.getByText("pnpm dev").tagName).toBe("CODE");
    expect(container.querySelector("pre code")).toHaveTextContent(
      "pnpm install"
    );
    expect(container.textContent).not.toContain("**");
  });

  it("renders bullet lists and keeps an ordered list's start number", () => {
    const { container } = render(
      <AiMarkdown text={"- Auth\n- Caching\n\n3. Third\n4. Fourth"} />
    );

    const [ul, ol] = [
      container.querySelector("ul"),
      container.querySelector("ol"),
    ];
    expect(ul?.querySelectorAll("li")).toHaveLength(2);
    expect(ol?.querySelectorAll("li")).toHaveLength(2);
    expect(ol).toHaveAttribute("start", "3");
  });

  it("does not render raw HTML from the model", () => {
    const { container } = render(
      <AiMarkdown
        text={
          'Hi <script>alert(1)</script><img src=x onerror="alert(1)"> there'
        }
      />
    );

    expect(container.querySelector("script, img")).toBeNull();
    expect(container.innerHTML).not.toContain("onerror");
  });

  it("drops javascript: links and opens safe links in a new tab", () => {
    render(
      <AiMarkdown
        text={"[bad](javascript:alert(1)) and [docs](https://nextjs.org/docs)"}
      />
    );

    expect(
      screen.getByText("bad").closest("a")?.getAttribute("href") ?? ""
    ).not.toMatch(/javascript:/i);
    const docs = screen.getByRole("link", { name: "docs" });
    expect(docs).toHaveAttribute("href", "https://nextjs.org/docs");
    expect(docs).toHaveAttribute("target", "_blank");
    expect(docs).toHaveAttribute("rel", "noopener noreferrer nofollow");
  });

  it("never loads images the model links to", () => {
    const { container } = render(
      <AiMarkdown text={"![diagram](https://example.com/x.png) shown"} />
    );

    expect(container.querySelector("img")).toBeNull();
    expect(container).toHaveTextContent("shown");
  });

  it("renders tables with header and body cells instead of raw pipes", () => {
    const { container } = render(
      <AiMarkdown
        text={
          "| Technology | Reason |\n|---|---:|\n| **Python** | Rapid prototyping |\n| `pytest` | Testing |"
        }
      />
    );

    expect(screen.getByRole("table")).toBeInTheDocument();
    expect(
      screen.getAllByRole("columnheader").map((cell) => cell.textContent)
    ).toEqual(["Technology", "Reason"]);
    expect(screen.getAllByRole("cell").map((cell) => cell.textContent)).toEqual(
      ["Python", "Rapid prototyping", "pytest", "Testing"]
    );
    expect(container.querySelector("td strong")).toHaveTextContent("Python");
    expect(screen.getByRole("cell", { name: "Testing" })).toHaveStyle({
      textAlign: "right",
    });
    expect(container.textContent).not.toContain("|");
  });

  it("lets wide tables scroll inside their own container", () => {
    render(<AiMarkdown text={"| A | B |\n|---|---|\n| 1 | 2 |"} />);

    expect(screen.getByRole("table").parentElement).toHaveClass(
      "overflow-x-auto"
    );
  });

  it("keeps single tildes that mean approximately", () => {
    const { container } = render(
      <AiMarkdown text="Takes ~5 minutes or ~10 runs, ~about~ that." />
    );

    expect(container.querySelector("del")).toBeNull();
    expect(container.textContent).toBe(
      "Takes ~5 minutes or ~10 runs, ~about~ that."
    );
  });

  it("renders plain text unchanged and nothing for an empty string", () => {
    const { container, rerender } = render(
      <AiMarkdown text="Just a sentence, 2 * 3 = 6, in my_repo." />
    );
    expect(container.textContent).toBe(
      "Just a sentence, 2 * 3 = 6, in my_repo."
    );

    rerender(<AiMarkdown text="" />);
    expect(container.textContent).toBe("");
  });
});
