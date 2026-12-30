import React from "react";
import "@testing-library/jest-dom/vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import RematchForm from "@/components/compare/RematchForm";

const push = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ push }) }));

describe("RematchForm swap players", () => {
  beforeEach(() => {
    push.mockClear();
  });

  afterEach(() => {
    cleanup();
  });

  it("swaps both players without starting the duel", () => {
    render(<RematchForm defaultLeft="alice" defaultRight="bob" />);
    const [player1, player2] = screen.getAllByRole("textbox");

    fireEvent.click(screen.getByRole("button", { name: "Swap players" }));

    expect(player1).toHaveValue("bob");
    expect(player2).toHaveValue("alice");
    expect(push).not.toHaveBeenCalled();
  });

  it("swaps values typed after the form renders", () => {
    render(<RematchForm />);
    const [player1, player2] = screen.getAllByRole("textbox");
    fireEvent.change(player1, { target: { value: "https://github.com/a" } });
    fireEvent.change(player2, { target: { value: "b" } });

    fireEvent.click(screen.getByRole("button", { name: "Swap players" }));

    expect(player1).toHaveValue("b");
    expect(player2).toHaveValue("https://github.com/a");
  });

  it("is disabled only while both players are empty", () => {
    render(<RematchForm />);
    const swap = screen.getByRole("button", { name: "Swap players" });
    expect(swap).toBeDisabled();

    const [player1] = screen.getAllByRole("textbox");
    fireEvent.change(player1, { target: { value: "alice" } });
    expect(swap).toBeEnabled();
  });
});
