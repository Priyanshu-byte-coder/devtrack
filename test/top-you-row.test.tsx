import "@testing-library/jest-dom/vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

const push = vi.hoisted(() => vi.fn());
vi.mock("next/navigation", () => ({ useRouter: () => ({ push }) }));
vi.mock("next-auth/react", () => ({ useSession: () => ({ data: null }) }));
vi.mock("next-intl", () => ({ useTranslations: () => (key: string) => key }));
vi.mock("@/components/top/MonumentStage", () => ({ default: () => null }));
vi.mock("@/components/Link", () => ({
  default: (props: React.AnchorHTMLAttributes<HTMLAnchorElement>) => (
    <a {...props} />
  ),
}));

import ReadmeGuideBody from "@/components/guides/ReadmeGuideBody";
import TopBoardView from "@/components/top/TopBoardView";

const board = (count: number) =>
  render(
    <TopBoardView
      board={{ kind: "language", slug: "rust" }}
      crumb="Rust"
      path="/top/rust"
      title="Top Rust developers"
      intro="Intro"
      developers={Array.from({ length: count }, (_, i) => ({
        login: `dev${i + 1}`,
        name: null,
        bio: null,
        location: null,
        followers: 1000 - i,
      }))}
      others={{ heading: "Other languages", wall: null }}
      footer="Footer"
    />
  );

afterEach(() => {
  cleanup();
  push.mockReset();
});

describe("your row on a top developers list", () => {
  it("sits after the third place and leaves the numbering alone", () => {
    const { container } = board(5);
    const form = container.querySelector("form")!;
    expect(form.previousElementSibling!.children).toHaveLength(3);
    const rest = form.nextElementSibling!;
    expect(rest).toHaveAttribute("start", "4");
    expect(rest.querySelector(".tp-dev__rank")).toHaveTextContent("4");
    expect(container.querySelectorAll(".tp-dev")).toHaveLength(5);
  });

  it("opens the profile of the name you give", () => {
    board(3);
    fireEvent.change(screen.getByLabelText("And you?"), {
      target: { value: "https://github.com/OctoCat" },
    });
    fireEvent.click(screen.getByRole("button", { name: "See my tier" }));
    expect(push).toHaveBeenCalledWith("/u/octocat");
  });

  it("says when the name can't be a GitHub username", () => {
    board(3);
    fireEvent.change(screen.getByLabelText("And you?"), {
      target: { value: "not a name" },
    });
    fireEvent.click(screen.getByRole("button", { name: "See my tier" }));
    expect(screen.getByRole("alert")).toBeInTheDocument();
    expect(push).not.toHaveBeenCalled();
  });

  it("doesn't promise a rank for people who aren't members", () => {
    const { container } = board(3);
    expect(container.textContent).not.toMatch(/rank on DevTrack/);
  });
});

describe("README guide badges", () => {
  it("only offers the copy button once there is a real name", () => {
    const { container } = render(<ReadmeGuideBody />);
    const field = screen.getByLabelText("Your GitHub username");
    expect(container).toHaveTextContent("user=YOUR_LOGIN");
    expect(screen.queryByRole("button")).toBeNull();

    fireEvent.change(field, { target: { value: "not a name" } });
    expect(screen.queryByRole("button")).toBeNull();
    expect(field).toHaveAttribute("aria-invalid", "true");

    fireEvent.change(field, { target: { value: "@octocat" } });
    expect(container).toHaveTextContent("user=octocat");
    expect(container).not.toHaveTextContent("YOUR_LOGIN");
    expect(screen.getByRole("button")).toBeInTheDocument();
  });
});
