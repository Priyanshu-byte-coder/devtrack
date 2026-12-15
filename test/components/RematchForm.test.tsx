// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import RematchForm from "@/components/compare/RematchForm";

const pushMock = vi.fn();

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: pushMock }),
}));

describe("RematchForm", () => {
  beforeEach(() => {
    pushMock.mockReset();
  });

  it("disables Swap players when both inputs are empty", () => {
    render(<RematchForm />);
    const swapButton = screen.getByRole("button", { name: "Swap players" });
    expect(swapButton.hasAttribute("disabled")).toBe(true);
  });

  it("swaps Player 1 and Player 2 inputs and navigates in swapped order", () => {
    render(<RematchForm defaultLeft="octocat" defaultRight="torvalds" />);
    const inputs = screen.getAllByPlaceholderText(
      "github-username"
    ) as HTMLInputElement[];
    expect(inputs[0].value).toBe("octocat");
    expect(inputs[1].value).toBe("torvalds");

    fireEvent.click(screen.getByRole("button", { name: "Swap players" }));
    expect(inputs[0].value).toBe("torvalds");
    expect(inputs[1].value).toBe("octocat");

    fireEvent.click(screen.getByRole("button", { name: "Fight" }));
    expect(pushMock).toHaveBeenCalledWith("/compare/torvalds-vs-octocat");
  });
});
